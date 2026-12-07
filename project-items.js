// The folder tree uses existing folder_items links. File bytes remain in PostgreSQL.
const tables = {file:'research_files', note:'notes', folder:'research_folders'};
const issue = (message,status=400) => Object.assign(new Error(message),{status});
const columns = {
  file:'id,original_name,citation_meta,modified_at',
  note:'id,project,collection,revision,modified_at',
  folder:'id,project,collection,parent,name,modified_at'
};
export async function installExplorerSchema(q) {
  for (const table of Object.values(tables)) {
    await q(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS modified_at timestamptz`);
  }
  await q(`CREATE OR REPLACE FUNCTION rf_touch_item() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN NEW.modified_at=clock_timestamp(); RETURN NEW; END $$`);
  for (const table of Object.values(tables)) {
    await q(`CREATE OR REPLACE TRIGGER rf_touch BEFORE INSERT OR UPDATE ON ${table}
      FOR EACH ROW EXECUTE FUNCTION rf_touch_item()`);
  }
  await q(`CREATE TABLE IF NOT EXISTS explorer_undo (
    token uuid PRIMARY KEY,workspace_id integer REFERENCES workspaces ON DELETE CASCADE,
    actor integer REFERENCES users ON DELETE CASCADE,project text NOT NULL,
    changes jsonb NOT NULL,expires timestamptz NOT NULL DEFAULT now()+interval '10 minutes')`);
}

export function registerExplorer(app,{required,transaction,activity}) {
  function route(method,path,handler) {
    app[method]('/api/items/'+path,required,async(req,res,next)=>{
      try {
        const result=await transaction(async c=>{
          await c.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
          const ws=req.workspaceId,actor=req.session.userId,{project,workspaceId}=req.body;
          if(ws!==workspaceId)throw issue('Workspace changed',409);
          await c.query('SELECT pg_advisory_xact_lock(721,$1)',[ws]);
          const {rows:[settings]}=await c.query('SELECT * FROM library_projects WHERE workspace_id=$1 AND name=$2 FOR SHARE',[ws,project]);
          if(!settings)throw issue('Project no longer exists',404);
          const query=async(sql,args)=>(await c.query(sql,args)).rows;
          return handler({query,ws,actor,project,settings,body:req.body,log:(msg,k,id)=>activity(c,ws,actor,msg,k,id)});
        });
        res.status(path==='copy'?201:200).json(result);
      } catch(e) {
        if(['40001','40P01','23505','23503'].includes(e.code))return res.status(409).json({error:'The destination or item changed, or a folder here has the same name. Choose another location or retry.'});
        next(e);
      }
    });
  }
  async function location(ctx,kind,id) {
    const {query,project,ws}=ctx;
    const [row]=await query(`SELECT ${columns[kind]} FROM ${tables[kind]} WHERE workspace_id=$1 AND id=$2 FOR UPDATE`,[ws,id]);
    if(!row)throw issue('Item no longer exists',409);
    if(kind==='folder'){
      if(row.project!==project)throw issue('Folder belongs to another project');
      return {collection:row.collection,parent:row.parent};
    }
    const links=await query(`SELECT f.id FROM folder_items i JOIN research_folders f ON f.id=i.folder_id
      WHERE i.${kind}_id=$1 AND f.workspace_id=$2 AND f.project=$3 ORDER BY f.id`,[id,ws,project]);
    return kind==='file'?{library:row.citation_meta?.library||{},links:links.map(r=>r.id)}:
      {project:row.project,collection:row.collection,links:links.map(r=>r.id)};
  }
  async function setLocation(ctx,kind,id,loc) {
    const {query,ws,project}=ctx;
    if(kind==='folder'){
      await query('UPDATE research_folders SET collection=$3,parent=$4 WHERE workspace_id=$1 AND id=$2',[ws,id,loc.collection,loc.parent]);return;
    }
    await query(`DELETE FROM folder_items i USING research_folders f WHERE f.id=i.folder_id AND f.workspace_id=$1 AND f.project=$2 AND i.${kind}_id=$3`,[ws,project,id]);
    for(const fid of loc.links) {
      const placed=await query(`INSERT INTO folder_items(folder_id,${kind}_id) SELECT id,$1 FROM research_folders WHERE workspace_id=$2 AND project=$3 AND id=$4 RETURNING folder_id`,[id,ws,project,fid]);
      if(!placed.length)throw issue('Original folder no longer exists',409);
    }
    if(kind==='note')await query('UPDATE notes SET project=$3,collection=$4,revision=revision+1 WHERE workspace_id=$1 AND id=$2',[ws,id,loc.project,loc.collection]);
    else await query("UPDATE research_files SET citation_meta=jsonb_set(coalesce(citation_meta,'{}'),'{library}',$3::jsonb) WHERE workspace_id=$1 AND id=$2",[ws,id,JSON.stringify(loc.library)]);
  }
  async function transfer(ctx,copy) {
    const {query,ws,project,body,settings}=ctx;
    const {items,destination}=body;
    if(!Array.isArray(items)||!items.length||items.length>500||items.some(i=>!i||!Object.hasOwn(tables,i.kind)||!Number.isSafeInteger(i.id)))throw issue('Choose 1–500 items');
    const {collection,folderId}=destination||{};
    if(typeof collection!=='string'||collection.length>160||!(folderId===null||Number.isSafeInteger(folderId)))throw issue('Choose a destination');
    const folders=await query('SELECT id,name,parent,collection FROM research_folders WHERE workspace_id=$1 AND project=$2 ORDER BY id FOR UPDATE',[ws,project]);
    const byId=new Map(folders.map(f=>[f.id,f]));
    if(folderId&&byId.get(folderId)?.collection!==collection)throw issue('Destination folder changed',409);
    const collectionRows=await query('SELECT name,project FROM library_collections WHERE workspace_id=$1',[ws]);
    if(collection&&!folderId&&!settings.collections.includes(collection)&&!collectionRows.some(r=>r.project===project&&r.name===collection)){
      const known=await query(`SELECT 1 WHERE EXISTS(SELECT FROM tasks WHERE workspace_id=$1 AND project=$2 AND split_part(task_group,' / ',1)=$3)
        OR EXISTS(SELECT FROM notes WHERE workspace_id=$1 AND project=$2 AND collection=$3)
        OR EXISTS(SELECT FROM research_folders WHERE workspace_id=$1 AND project=$2 AND collection=$3)
        OR EXISTS(SELECT FROM research_files WHERE workspace_id=$1 AND citation_meta->'library'->'projects' ? $2 AND citation_meta->'library'->'collections' ? $3)`,[ws,project,collection]);
      if(!known.length)throw issue('Destination collection changed',409);
    }
    const selected=new Set(items.filter(i=>i.kind==='folder').map(i=>i.id));
    function nested(id){for(let f=byId.get(id);f;f=byId.get(f.parent))if(selected.has(f.id))return true;return false;}
    if(nested(folderId))throw issue('Choose a destination outside the selected folders');
    const links=await query('SELECT i.* FROM folder_items i JOIN research_folders f ON i.folder_id=f.id WHERE f.workspace_id=$1 AND f.project=$2',[ws,project]);
    const changes=[],records=[],handled=new Map();
    async function place(kind,id,parent) {
      const key=kind+id;
      if(handled.has(key)){
        if(kind!=='folder'&&parent)await query(`INSERT INTO folder_items(folder_id,${kind}_id) VALUES($1,$2) ON CONFLICT DO NOTHING`,[parent,handled.get(key)]);
        return;
      }
      const before=await location(ctx,kind,id);
      let target=id;
      if(copy){
        let sql;
        if(kind==='folder'){
          const base=byId.get(id).name;let name=base,n=1;
          while((await query('SELECT 1 FROM research_folders WHERE workspace_id=$1 AND project=$2 AND collection=$3 AND parent IS NOT DISTINCT FROM $4 AND lower(name)=lower($5)',[ws,project,collection,parent,name])).length)name=base+' (copy '+(n++)+')';
          target=(await query('INSERT INTO research_folders(workspace_id,project,collection,parent,name) VALUES($1,$2,$3,$4,$5) RETURNING id',[ws,project,collection,parent,name]))[0].id;
        }else{
          const fields=kind==='note'?'workspace_id,body,author_id,source_id,task_id':'workspace_id,original_name,mime_type,bytes,content,uploaded_by,reading_status,project_phase,tags,citation_meta,user_notes,ai_review_data';
          sql=`INSERT INTO ${tables[kind]}(${fields}) SELECT ${fields} FROM ${tables[kind]} WHERE workspace_id=$1 AND id=$2 RETURNING id`;
          target=(await query(sql,[ws,id]))[0].id;
          if(kind==='note')for(const [table,col] of [['note_task_links','task_id'],['note_source_links','source_id']])await query(`INSERT INTO ${table} SELECT $1,${col} FROM ${table} WHERE note_id=$2`,[target,id]);
          else await query('INSERT INTO file_comments(file_id,author_id,body,x,y) SELECT $1,author_id,body,x,y FROM file_comments WHERE file_id=$2',[target,id]);
        }
      }
      handled.set(key,target);
      let after={collection,parent};
      if(kind==='note')after={project,collection:collection||null,links:parent?[parent]:[]};
      if(kind==='file'){
        const lib=copy?{}:structuredClone(before.library);
        const prior=lib.collections||[];
        const projects=lib.projects?.length?lib.projects:collectionRows.filter(r=>r.project&&prior.includes(r.name)).map(r=>r.project);
        lib.projects=[...new Set([...projects,project])];
        lib.collections=[...new Set([...prior,...(collection?[collection]:[])])];
        lib.excludedCollections={...lib.excludedCollections,[project]:lib.collections.filter(n=>n!==collection)};
        if(collection&&!prior.includes(collection))for(const p of projects.filter(p=>p!==project))lib.excludedCollections[p]=[...new Set([...(lib.excludedCollections[p]||[]),collection])];
        after={library:lib,links:parent?[parent]:[]};
      }
      await setLocation(ctx,kind,target,after);
      changes.push({kind,id:target,before});
      if(kind==='folder'){
        for(const f of folders.filter(f=>f.parent===id))await place('folder',f.id,target);
        for(const r of links.filter(r=>r.folder_id===id)){
          if(r.task_id){if(copy)await query('INSERT INTO folder_items(folder_id,task_id) VALUES($1,$2)',[target,r.task_id]);}
          else await place(r.file_id?'file':'note',r.file_id||r.note_id,target);
        }
      }
    }
    for(const i of items){
      if(i.kind==='folder'&&nested(byId.get(i.id)?.parent))continue;
      if(i.kind!=='folder'&&links.some(r=>r[i.kind+'_id']===i.id&&nested(r.folder_id)))continue;
      await place(i.kind,i.id,folderId);
    }
    for(const change of changes){
      const {kind,id}=change;
      change.after=await location(ctx,kind,id);
      records.push({kind,location:change.after,...(await query(`SELECT ${columns[kind]} FROM ${tables[kind]} WHERE id=$1`,[id]))[0]});
      await ctx.log((copy?'Copied ':'Moved ')+kind+' to '+(collection||project),kind,id);
    }
    let undo=null;
    if(!copy){
      await query('DELETE FROM explorer_undo WHERE expires<now()');
      undo=(await query('INSERT INTO explorer_undo(token,workspace_id,actor,project,changes) VALUES(gen_random_uuid(),$1,$2,$3,$4) RETURNING token',[ws,ctx.actor,project,JSON.stringify(changes)]))[0].token;
    }
    return {records,undo};
  }
  route('post','delete',async ctx=>{
    const items=ctx.body.items;
    if(!Array.isArray(items)||!items.length||items.length>500)throw issue('Choose 1–500 items');
    for(const item of items){
      if(!item||!Object.hasOwn(tables,item.kind)||!Number.isSafeInteger(item.id))throw issue('Invalid item');
      await location(ctx,item.kind,item.id);
    }
    for(const {kind,id} of items)await ctx.query(`DELETE FROM ${tables[kind]} WHERE workspace_id=$1 AND id=$2`,[ctx.ws,id]);
    await ctx.log('Deleted '+items.length+' selected items');
    return {ok:true};
  });
  route('patch','move',ctx=>transfer(ctx,false));
  route('post','copy',ctx=>transfer(ctx,true));
  route('post','undo',async ctx=>{
    const {query,ws,actor,project,body}=ctx;
    const [entry]=await query('DELETE FROM explorer_undo WHERE token=$1 AND workspace_id=$2 AND actor=$3 AND project=$4 AND expires>now() RETURNING changes',[body.token,ws,actor,project]);
    if(!entry)throw issue('Undo expired',409);
    for(const {kind,id,after} of entry.changes){
      const current=await location(ctx,kind,id);
      const [same]=await query('SELECT $1::jsonb=$2::jsonb AS ok',[JSON.stringify(current),JSON.stringify(after)]);
      if(!same.ok)throw issue('An item has moved again. Undo cancelled.',409);
    }
    // Validate the restored graph, including folders reorganised after the move.
    const graph=new Map((await query('SELECT id,parent,collection FROM research_folders WHERE workspace_id=$1 AND project=$2 FOR UPDATE',[ws,project])).map(f=>[f.id,f]));
    for(const change of entry.changes)if(change.kind==='folder')graph.set(change.id,{id:change.id,...change.before});
    for(const f of graph.values()){
      const seen=new Set();
      for(let node=f;node;node=graph.get(node.parent)){
        if(seen.has(node.id)||node.parent&&graph.get(node.parent)?.collection!==node.collection)
          throw issue('The original folder hierarchy changed. Undo cancelled.',409);
        seen.add(node.id);
      }
    }
    for(const {kind,id,before} of entry.changes)await setLocation(ctx,kind,id,before);
    await ctx.log('Undid item move');
    return {ok:true};
  });
}

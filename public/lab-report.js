export const labLabels = ['Problem', 'Concept', 'Solution', 'Analysis', 'Takeaway'];
const heading = /^\s*(?:\*\*)?(Problem|Concept|Solution|Analysis|Takeaway):(?:\*\*)?[ \t]*(.*)$/i;

export function splitLabNotes(text) {
  const blocks = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const match = heading.exec(line);
    if (match) {
      const label = labLabels.find(item => item.toLowerCase() === match[1].toLowerCase());
      blocks.push({ label, text: match[2] });
    } else if (blocks.length) {
      blocks[blocks.length - 1].text += '\n' + line;
    } else {
      blocks.push({ label: '', text: line });
    }
  }
  return blocks.map(block => ({ ...block, text: block.text.trim() }));
}

export function labText(entries = {}) {
  return labLabels.map(label => '**' + label + ':** ' + (entries[label] || '')).join('\n');
}

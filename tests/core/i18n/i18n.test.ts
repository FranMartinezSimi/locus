import { describe, expect, it } from 'vitest';
import { EN, ES, translate, type TKey } from '../../../src/core/i18n';
import { parseTabularText, summarizeTable } from '../../../src/core/data';
import { LOCUS_FILE_EXT, deserializeBoard, serializeBoard } from '../../../src/core/persistence';

describe('i18n (ES / EN parity & translation)', () => {
  it('maintains 100% identical key sets between Spanish and English with non-empty values', () => {
    const esKeys = Object.keys(ES).sort();
    const enKeys = Object.keys(EN).sort();
    expect(enKeys).toEqual(esKeys);
    for (const key of esKeys as TKey[]) {
      expect(translate('es', key).trim().length).toBeGreaterThan(0);
      expect(translate('en', key).trim().length).toBeGreaterThan(0);
    }
  });

  it('produces natural English summaries when lang === "en"', () => {
    const csv = ['x,y', '1,10', '2,20', '3,31', '4,40', '5,49'].join('\n');
    const table = parseTabularText(csv, 'csv', 'linear.csv');
    const summary = summarizeTable(table, 'en');
    expect(summary.bullets[0]).toContain('5 rows and 2 columns');
    expect(summary.suggestedChart?.label).toContain('Plot');
  });
});

describe('.locus file format', () => {
  it('uses .locus extension and stamps schema locus/1 while staying backward-compatible', () => {
    expect(LOCUS_FILE_EXT).toBe('.locus');
    const legacyJson = JSON.stringify({
      version: 1,
      title: 'Legacy',
      theme: 'white',
      nodes: [],
      edges: [],
      strokes: [],
    });
    const parsed = deserializeBoard(legacyJson);
    expect(parsed.schema).toBe('locus/1');
    const reserialized = serializeBoard(parsed);
    expect(reserialized).toContain('"schema": "locus/1"');
  });
});

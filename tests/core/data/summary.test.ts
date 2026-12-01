import { describe, expect, it } from 'vitest';
import { parseTabularText, summarizeTable } from '../../../src/core/data';

describe('summarizeTable (plain-Spanish dataset diagnostics)', () => {
  it('detects missing values, outliers with row numbers, and strong positive correlation', () => {
    const csv = [
      'id,unidades,monto,region',
      '1,10,100,Norte',
      '2,20,202,Centro',
      '3,30,298,Sur',
      '4,40,405,Norte',
      '5,50,499,Centro',
      '6,60,602,Sur',
      '7,70,,Norte',
      '8,15,2400,Sur',
    ].join('\n');

    const table = parseTabularText(csv, 'csv', 'ventas.csv');
    const summary = summarizeTable(table);

    expect(summary.missingCells).toBe(1);
    expect(summary.outlierCount).toBeGreaterThanOrEqual(1);
    expect(summary.bullets.some((b) => b.includes('Faltan datos'))).toBe(true);
    expect(summary.bullets.some((b) => b.includes('atípico') && b.includes('#8'))).toBe(true);
  });

  it('suggests scatter plot for strongly correlated numeric columns', () => {
    const csv = [
      'x,y',
      '1,10',
      '2,21',
      '3,29',
      '4,41',
      '5,50',
      '6,62',
    ].join('\n');

    const table = parseTabularText(csv, 'csv', 'lineal.csv');
    const summary = summarizeTable(table);

    expect(summary.suggestedChart?.plotType).toBe('scatter');
    expect(summary.suggestedChart?.xColumn).toBe('x');
    expect(summary.suggestedChart?.yColumn).toBe('y');
    expect(summary.bullets.some((b) => b.includes('suben casi juntos'))).toBe(true);
  });

  it('suggests distribution plot for a single numeric column', () => {
    const csv = ['nota', '5.2', '6.1', '4.8', '5.9', '6.4'].join('\n');
    const table = parseTabularText(csv, 'csv', 'notas.csv');
    const summary = summarizeTable(table);

    expect(summary.suggestedChart?.plotType).toBe('distribution');
    expect(summary.suggestedChart?.yColumn).toBe('nota');
    expect(summary.missingCells).toBe(0);
  });
});

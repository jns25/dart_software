import { segmentAtPoint, segmentLabel } from '@willy-pally/engine';
import { describe, expect, it, vi } from 'vitest';
import { SimulatorSource } from '../src/sources/simulator';
import type { DartInput } from '../src/sources/types';
import { seg } from './helpers';

function collect(source: SimulatorSource): DartInput[] {
  const darts: DartInput[] = [];
  source.on('dart', (d) => darts.push(d));
  return darts;
}

describe('SimulatorSource', () => {
  it('liefert nichts, solange er nicht gestartet ist', async () => {
    const source = new SimulatorSource({ seed: 1 });
    const darts = collect(source);
    const cleared = vi.fn();
    source.on('board-cleared', cleared);
    source.throwSegment(seg('T20'));
    source.takeout();
    expect(darts).toEqual([]);
    expect(cleared).not.toHaveBeenCalled();
    expect(source.status()).toMatchObject({ connected: false, lastMessageAt: null });
    await source.start();
    expect(source.status().connected).toBe(true);
    await source.stop();
    expect(source.status()).toMatchObject({ connected: false, detail: 'Simulator gestoppt' });
  });

  it('wirft ein Segment exakt und mit Koordinaten in dessen Mitte', async () => {
    const source = new SimulatorSource({ seed: 1, now: () => new Date('2026-12-04T10:00:00Z') });
    await source.start();
    const darts = collect(source);
    source.throwSegment(seg('T20'));
    expect(darts).toHaveLength(1);
    expect(darts[0]).toMatchObject({
      segment: seg('T20'),
      source: 'simulator',
      receivedAt: '2026-12-04T10:00:00.000Z',
    });
    expect(segmentAtPoint(darts[0]?.coords as never)).toEqual(seg('T20'));
    expect(source.status().lastMessageAt).toBe('2026-12-04T10:00:00.000Z');
  });

  it('wirft an einen Punkt und leitet das Segment daraus ab', async () => {
    const source = new SimulatorSource({ seed: 1 });
    await source.start();
    const darts = collect(source);
    source.throwAtPoint({ x: 0, y: 0 });
    source.throwAtPoint({ x: 0, y: 300 });
    expect(darts.map((d) => segmentLabel(d.segment))).toEqual(['BULL', 'MISS']);
  });

  it('Zielwurf ohne Streuung trifft das Ziel', async () => {
    const source = new SimulatorSource({ seed: 3 });
    await source.start();
    const darts = collect(source);
    for (const label of ['T20', 'D16', 'S5', '25', 'BULL']) source.throwAimed(seg(label), 0);
    expect(darts.map((d) => segmentLabel(d.segment))).toEqual(['T20', 'D16', 'S5', '25', 'BULL']);
  });

  it('Zielwurf streut und ist mit gleichem Seed reproduzierbar', async () => {
    const run = async (seed: number) => {
      const source = new SimulatorSource({ seed });
      await source.start();
      const darts = collect(source);
      for (let i = 0; i < 30; i++) source.throwAimed(seg('T20'), 40);
      return darts.map((d) => segmentLabel(d.segment));
    };
    const a = await run(5);
    expect(a).toEqual(await run(5));
    expect(a).not.toEqual(await run(6));
    expect(new Set(a).size).toBeGreaterThan(3);
  });

  it('meldet Takeout und Statusänderungen', async () => {
    const source = new SimulatorSource({ seed: 1 });
    const status = vi.fn();
    const cleared = vi.fn();
    source.on('status', status);
    source.on('board-cleared', cleared);
    await source.start();
    source.takeout();
    expect(cleared).toHaveBeenCalledTimes(1);
    expect(status).toHaveBeenCalled();
  });
});

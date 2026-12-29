import { expect, it } from 'vitest';
import { type NetworkPort, MAX_NETWORK_PORTS } from '@koxora/project';
import { invalidPortIds, portSeries } from './network-drafts';

it('blocks newly equivalent Unicode names without invalidating older profiles', () => {
  const saved = [
    { id: 'a', name: 'Étage 01' },
    { id: 'b', name: 'E\u0301tage 01' },
  ];
  expect(
    portSeries(saved.slice(0, 1), 'e\u0301tage 01', '', '1', {}).error,
  ).toBe('network.seriesDuplicate');
  expect(invalidPortIds(saved, saved.slice(0, 1))).toEqual(new Set(['a', 'b']));
  expect(
    invalidPortIds(
      saved.map((p) => ({ ...p, speed: 1000 })),
      saved,
    ),
  ).toEqual(new Set());
});

it('increments just the trailing digits and previews unbound port details', () => {
  const existing = [{ id: 'wan', name: 'WAN', patch: 'PP-A-101' }];
  const preview = portSeries(existing, 'Gi1/0/09', 'PP-A-099', '3', {
    medium: 'fiber',
    speed: 10000,
  });
  expect(preview.ports).toEqual([
    { name: 'Gi1/0/09', patch: 'PP-A-099', medium: 'fiber', speed: 10000 },
    { name: 'Gi1/0/10', patch: 'PP-A-100', medium: 'fiber', speed: 10000 },
    { name: 'Gi1/0/11', patch: 'PP-A-101', medium: 'fiber', speed: 10000 },
  ]);
  expect(existing).toEqual([{ id: 'wan', name: 'WAN', patch: 'PP-A-101' }]);
  expect(portSeries([], '0', '', '2', {}).ports).toEqual([
    { name: '0' },
    { name: '1' },
  ]);
  expect(
    portSeries([], 'Étage 99999999999999999', '', '2', {}).ports?.[1].name,
  ).toBe('Étage 100000000000000000');
});

it('refuses the whole series when a later port collides with a draft name', () => {
  const ports = [{ id: 'p', name: 'büro 04' }];
  expect(portSeries(ports, 'BÜRO 01', '', '10', {})).toEqual({
    error: 'network.seriesDuplicate',
    name: 'BÜRO 04',
  });
  expect(portSeries(ports, 'BÜRO 01', '', '3', {}).ports).toHaveLength(3);
});

it.each([
  '',
  '0',
  '-1',
  '1.5',
  '2e1',
  ' 1',
  '+1',
  '257',
  '1000',
  '9'.repeat(100),
])('rejects an invalid count %s', (count) => {
  expect(portSeries([], 'P1', '', count, {})).toEqual({
    error: 'network.seriesLimit',
  });
});

it('checks capacity before generating and includes the exact final socket', () => {
  const ports = [{ id: '1', name: 'WAN' }];
  expect(portSeries(ports, 'P1', '', '255', {}).ports).toHaveLength(
    MAX_NETWORK_PORTS - 1,
  );
  expect(portSeries(ports, 'P1', '', '256', {})).toEqual({
    error: 'network.seriesLimit',
  });
});

it.each([
  ['LAN', ''],
  ['', 'PP1'],
  ['LAN1', 'PP'],
  ['LAN1', 'PP1 '],
  ['LAN1', '⏎'],
  ['P1\n', ''],
])(
  'requires an unambiguous trailing number in %s and any provided reference %s',
  (first, patch) => {
    expect(portSeries([], first, patch, '1', {})).toEqual({
      error: 'network.seriesNumber',
    });
  },
);

it('checks the last generated name, mapping and speed against native limits', () => {
  const end = 'x'.repeat(79) + '9';
  expect(
    portSeries([], end, end, '1', { speed: 100000000 }).ports,
  ).toHaveLength(1);
  for (const [first, mapping] of [
    [end, ''],
    ['P1', end],
    [' P1', ''],
    ['P1', 'P\t1'],
  ])
    expect(portSeries([], first, mapping, '2', {})).toEqual({
      error: 'network.seriesInvalid',
    });
  for (const speed of [0, -1, 0.1, Infinity, 100000001])
    expect(portSeries([], 'P1', '', '1', { speed })).toEqual({
      error: 'network.seriesInvalid',
    });
});

it('marks duplicate and incomplete port drafts across pages by stable ID', () => {
  const ports: NetworkPort[] = Array.from({ length: 24 }, (_, i) => ({
    id: String(i),
    name: 'SFP ' + i,
  }));
  ports[22].name = 'sfp 0';
  ports[12].patch = 'invalid ';
  ports[5].name = '';
  ports[2].speed = 0;
  expect(invalidPortIds(ports)).toEqual(new Set(['0', '22', '12', '5', '2']));
});

import { expect, it } from 'vitest';
import { drawioDevice } from './drawio-devices';
import { DrawioStyle } from './drawio-style';
import { isNetworkDevice } from './assistant-network';
import { isShapeKind } from './shapes';

it.each([
  ['mxgraph.networks.router', 'router', 'isometric-router'],
  ['mxgraph.networks.switch', 'network-switch', 'isometric-switch'],
  ['mxgraph.networks.rack', 'server-rack', 'isometric-rack'],
  ['mxgraph.networks.patch_panel', 'patch-panel', 'isometric-patch-panel'],
  [
    'mxgraph.networks2.icon;network2Icon=mxgraph.networks2.server',
    'server',
    'isometric-server',
  ],
  [
    'mxgraph.networks2.icon;network2Icon=mxgraph.networks2.cctv',
    'video-camera',
    'isometric-ip-camera',
  ],
  ['mxgraph.cisco.routers.router', 'router', 'isometric-router'],
  [
    'mxgraph.cisco.switches.layer_3_switch',
    'network-switch',
    'isometric-switch',
  ],
  ['mxgraph.cisco.security.firewall', 'firewall', 'isometric-firewall'],
  [
    'mxgraph.cisco19.rect;prIcon=l2_switch',
    'network-switch',
    'isometric-switch',
  ],
  [
    'mxgraph.cisco19.rect;prIcon=dual_mode_access_point',
    'access-point',
    'isometric-access-point',
  ],
  ['mxgraph.cisco19.ip_phone2', 'ip-phone', 'ip-phone'],
])(
  'uses only editable native devices for %s and reports their substitution',
  (input, flat, projected) => {
    for (const [mode, expected] of [
      ['standard', flat],
      ['isometric', projected],
      ['rectangle', 'rectangle'],
    ] as const) {
      const style = new DrawioStyle('shape=' + input + ';');
      const kind = drawioDevice(style, mode)!;
      expect(kind).toBe(expected);
      expect(isShapeKind(kind)).toBe(true);
      expect(isNetworkDevice(kind)).toBe(mode !== 'rectangle');
      expect(style.finish()).toEqual(['shape']);
    }
  },
);

it.each([
  'mxgraph.networks.router.evil',
  'mxgraph.networks.Router',
  'mxgraph.networks.comm_link_edge',
  'mxgraph.networks2.router',
  'mxgraph.networks2.icon;network2Icon=mxgraph.networks.router',
  'mxgraph.networks2.icon;network2Icon=__proto__',
  'mxgraph.networks2.icon;network2Icon=https://example.invalid/router',
  'mxgraph.cisco.routers.unknown',
  'mxgraph.cisco19.rect;prIcon=constructor',
  'mxgraph.cisco19.rect;prIcon=router;prIcon=l2_switch',
  'mxgraph.cisco19.rect;network2Icon=mxgraph.networks2.router',
  'mxgraph.cisco19.rect',
  'rectangle;prIcon=router',
  'rectangle;shape=mxgraph.networks.switch',
  'mxgraph.networks.switch;shape=mxgraph.networks.router',
])(
  'does not infer equipment from a partial or ambiguous identifier in %s',
  (input) => {
    const style = new DrawioStyle('shape=' + input + ';');
    expect(drawioDevice(style, 'standard')).toBeUndefined();
    expect(style.shape()).toBe('rectangle');
    expect(style.finish().length).toBeGreaterThan(0);
  },
);

it('respects external captions and reports unsupported horizontal and vertical text alignment', () => {
  const below = new DrawioStyle(
    'verticalLabelPosition=bottom;verticalAlign=top;labelPosition=center',
  );
  expect(below.nodeAppearance('router', false, false).labelPosition).toBe(
    'below',
  );
  expect(below.finish()).toEqual([]);
  const above = new DrawioStyle(
    'verticalLabelPosition=top;verticalAlign=top;labelPosition=left',
  );
  expect(above.nodeAppearance('ellipse', false, false).labelPosition).toBe(
    'above',
  );
  expect(above.finish()).toEqual(['verticalAlign', 'labelPosition']);
  const text = new DrawioStyle('verticalLabelPosition=top');
  expect(
    text.nodeAppearance('text', true, false).labelPosition,
  ).toBeUndefined();
  expect(text.finish()).toEqual(['verticalLabelPosition']);
});

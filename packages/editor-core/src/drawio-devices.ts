import type { DrawioStyle } from './drawio-style';
import type { ShapeKind } from './shapes';

export type DrawioDeviceMode = 'standard' | 'isometric' | 'rectangle';

// Exact file format identifiers only. No drawing instructions, vendor artwork,
// network settings or executable stencil definitions come from the file.
const shapes = new Map<string, ShapeKind>();
const icons = new Map<string, ShapeKind>();
const panels = new Map<string, ShapeKind>();
function register(
  library: string,
  entries: Record<string, ShapeKind>,
  target = shapes,
) {
  for (const [name, kind] of Object.entries(entries))
    target.set(library + name, kind);
}

const equipment = {
  desktop_pc: 'workstation',
  firewall: 'firewall',
  hub: 'network-hub',
  laptop: 'laptop',
  load_balancer: 'load-balancer',
  mail_server: 'server',
  modem: 'isometric-modem',
  monitor: 'monitor',
  nas_filer: 'nas',
  patch_panel: 'patch-panel',
  pc: 'workstation',
  printer: 'printer',
  router: 'router',
  server: 'server',
  tablet: 'tablet',
} as const;
register('mxgraph.networks.', {
  ...equipment,
  mobile: 'phone',
  phone_1: 'phone',
  phone_2: 'phone',
  proxy_server: 'server',
  rack: 'server-rack',
  security_camera: 'video-camera',
  storage: 'storage-array',
  switch: 'network-switch',
  ups_enterprise: 'isometric-ups',
  ups_small: 'isometric-ups',
  web_server: 'server',
});
register(
  'mxgraph.networks2.',
  {
    ...equipment,
    antenna: 'antenna',
    cctv: 'video-camera',
    data_storage: 'storage-array',
    mobile_phone: 'phone',
    phone: 'phone',
    rack_cabinet: 'server-rack',
    ups: 'isometric-ups',
  },
  icons,
);
register('mxgraph.cisco.routers.', {
  router: 'router',
  wireless_router: 'wireless-router',
});
register('mxgraph.cisco.switches.', {
  layer_3_switch: 'network-switch',
  workgroup_switch: 'network-switch',
});
register('mxgraph.cisco.security.', {
  firewall: 'firewall',
  pix_firewall: 'firewall',
});
register('mxgraph.cisco.servers.', {
  file_server: 'server',
  fileserver: 'server',
  www_server: 'server',
});
register('mxgraph.cisco.hubs_and_gateways.', {
  generic_gateway: 'gateway',
  hub: 'network-hub',
});
register('mxgraph.cisco.computers_and_peripherals.', {
  laptop: 'laptop',
  pc: 'workstation',
  printer: 'printer',
  tablet: 'tablet',
  workstation: 'workstation',
});
register('mxgraph.cisco.modems_and_phones.', {
  ip_phone: 'ip-phone',
  modem: 'isometric-modem',
  phone: 'phone',
});
register('mxgraph.cisco19.', {
  cell_phone2: 'phone',
  dns_server2: 'server',
  ip_phone2: 'ip-phone',
  laptop2: 'laptop',
  printer2: 'printer',
  server2: 'server',
  wireless_access_point2: 'access-point',
});
register(
  '',
  {
    blade_server: 'blade-server',
    dual_mode_access_point: 'access-point',
    firewall: 'firewall',
    l2_switch: 'network-switch',
    l3_switch: 'network-switch',
    load_balancer: 'load-balancer',
    mesh_access_point: 'access-point',
    router: 'router',
    wireless_lan_controller: 'isometric-wireless-controller',
    wireless_router: 'wireless-router',
    workgroup_switch: 'network-switch',
  },
  panels,
);

const isometric = new Map<ShapeKind, ShapeKind>([
  ['access-point', 'isometric-access-point'],
  ['firewall', 'isometric-firewall'],
  ['gateway', 'isometric-gateway'],
  ['laptop', 'isometric-laptop'],
  ['load-balancer', 'isometric-load-balancer'],
  ['monitor', 'isometric-monitor'],
  ['nas', 'isometric-nas'],
  ['network-switch', 'isometric-switch'],
  ['patch-panel', 'isometric-patch-panel'],
  ['printer', 'isometric-laser-printer'],
  ['router', 'isometric-router'],
  ['server', 'isometric-server'],
  ['server-rack', 'isometric-rack'],
  ['storage-array', 'isometric-storage-array'],
  ['video-camera', 'isometric-ip-camera'],
  ['workstation', 'isometric-tower'],
]);

export function drawioDevice(style: DrawioStyle, mode: DrawioDeviceMode) {
  const raw = style.get('shape');
  if (!raw || style.losses.has('shape')) return;
  const icon =
    raw === 'mxgraph.networks2.icon'
      ? 'network2Icon'
      : raw === 'mxgraph.cisco19.rect'
        ? 'prIcon'
        : undefined;
  let kind = shapes.get(raw);
  if (icon) {
    const name = style.get(icon);
    kind =
      name && !style.losses.has(icon)
        ? (icon === 'prIcon' ? panels : icons).get(name)
        : undefined;
    if (!kind) style.losses.add(icon);
  }
  if (!kind) return;
  // All replacements are approximations, even when the device role matches.
  style.losses.add('shape');
  if (mode === 'rectangle') return 'rectangle';
  return mode === 'isometric' ? (isometric.get(kind) ?? kind) : kind;
}

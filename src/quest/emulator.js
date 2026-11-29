// `?emulate` (or `?emulate=quest3`): a pretend Meta Quest in a computer's browser, for testing the Quest page without
// the headset. IWER, Meta's Immersive Web Emulation Runtime, with its control panel for moving the head and
// controllers. Loaded only when asked for, so players never download it.
export async function installEmulator(name = 'quest2') {
  const [iwer, { DevUI }] = await Promise.all([import('iwer'), import('@iwer/devui')]);
  const devices = { quest2: iwer.metaQuest2, quest3: iwer.metaQuest3, questpro: iwer.metaQuestPro };
  const device = new iwer.XRDevice(devices[name] || iwer.metaQuest2);
  device.installDevUI(DevUI);
  // a computer's Chrome has a navigator.xr with no headset behind it: replace it
  device.installRuntime({ forceInstall: true });
  window.xrDevice = device;
  return device;
}

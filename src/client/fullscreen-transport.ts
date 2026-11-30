// Fullscreen transport overlays the image, so revealing it never resizes playback.
export function installFullscreenTransport(viewer: HTMLElement, transport: HTMLElement) {
  let visible = false, keyboard = false, focused = false;
  let pointer: { x: number; y: number } | null = null;
  const heldPointers = new Set<number>();
  const fullscreen = () => document.fullscreenElement === viewer;
  function show(next: boolean) {
    if (visible === next && viewer.dataset.transportVisible !== undefined) return;
    visible = next;
    viewer.dataset.transportVisible = String(next);
  }
  function update() {
    if (!fullscreen()) { show(false); return; }
    const bounds = viewer.getBoundingClientRect();
    const controls = transport.getBoundingClientRect();
    const inside = pointer && pointer.x >= bounds.left && pointer.x <= bounds.right && pointer.y >= bounds.top && pointer.y <= bounds.bottom;
    const bottom = inside && pointer!.y >= bounds.bottom - 24;
    const overControls = inside && visible && pointer!.y >= controls.top && pointer!.x >= controls.left && pointer!.x <= controls.right;
    show(Boolean(bottom || overControls || heldPointers.size || focused));
  }
  function move(event: PointerEvent) {
    if (!fullscreen()) return;
    pointer = { x: event.clientX, y: event.clientY }; update();
  }
  function down(event: PointerEvent) {
    if (!fullscreen()) return;
    keyboard = focused = false;
    if (fullscreen() && event.target instanceof Node && transport.contains(event.target)) heldPointers.add(event.pointerId);
    move(event);
  }
  function release(event: PointerEvent) { heldPointers.delete(event.pointerId); move(event); }
  function leave() { pointer = null; update(); }
  function key(event: KeyboardEvent) {
    if (!fullscreen() || event.metaKey || event.ctrlKey || event.altKey) return;
    keyboard = true;
    focused = transport.contains(document.activeElement);
    // Make the controls reachable before the browser performs Tab navigation.
    if (event.key === 'Tab' || focused) show(true);
  }
  function focus() { focused = keyboard && transport.contains(document.activeElement); update(); }
  function reset() { pointer = null; focused = keyboard = false; heldPointers.clear(); show(false); }
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerdown', down, true);
  document.addEventListener('pointerup', release, true);
  document.addEventListener('pointercancel', release, true);
  document.addEventListener('keydown', key, true);
  document.addEventListener('focusin', focus);
  viewer.addEventListener('pointerleave', leave);
  document.addEventListener('fullscreenchange', reset);
  window.addEventListener('blur', reset);
  return () => {
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerdown', down, true);
    document.removeEventListener('pointerup', release, true);
    document.removeEventListener('pointercancel', release, true);
    document.removeEventListener('keydown', key, true);
    document.removeEventListener('focusin', focus);
    viewer.removeEventListener('pointerleave', leave);
    document.removeEventListener('fullscreenchange', reset);
    window.removeEventListener('blur', reset);
    delete viewer.dataset.transportVisible;
  };
}

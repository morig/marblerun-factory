import RAPIER from '@dimforge/rapier2d-compat';

export type RapierModule = typeof RAPIER;

let ready: Promise<void> | null = null;
let initialized = false;

/** Rapier の WASM を1回だけ初期化する。2回目以降は同じ Promise を返す。 */
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init().then(() => {
    initialized = true;
  });
  return ready;
}

/** 初期化済みの Rapier を返す。initPhysics() の完了前に呼ぶと throw する。 */
export function getRapier(): RapierModule {
  if (!initialized) throw new Error('Rapier is not initialized: await initPhysics() first');
  return RAPIER;
}

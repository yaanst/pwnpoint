/**
 * Feature flags. Unfinished features are merged behind a flag set to `false`
 * instead of living on long-lived branches. Flip a flag in one small PR once
 * the feature is complete, then remove it: none is in use now.
 */
export const flags = {} as const satisfies Record<string, boolean>;

export type Flag = keyof typeof flags;

export function isEnabled(flag: Flag): boolean {
  return flags[flag];
}

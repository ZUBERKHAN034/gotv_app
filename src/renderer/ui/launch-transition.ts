import type { SweepOptions } from '../components/liquid-glass/glass-sweep'

// One page-turn treatment for completing setup and returning to the app.
export const LAUNCH_SWEEP = {
  from: 'bottom',
  colors: ['#18232f', '#3e607e', '#8ea9be', '#d4dfe6'],
  tune: { gather: 200, snap: 400, run: 1400, sink: 1, snapshotPixels: 2_000_000, staticGather: true },
} satisfies Pick<SweepOptions, 'from' | 'colors' | 'tune'>

import { clearR7Results } from '../../scripts/v3-visual/r7';

/** A run reports only what it captured: the scenes, checks and report of an earlier run (or an earlier commit) are cleared first. */
export default function globalSetup() {
  clearR7Results();
}

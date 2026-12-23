/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { EternityCanvas } from './components/EternityCanvas';

export default function App() {
  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#050507]">
      {/* Full-viewport 3D kinetic sculpture canvas */}
      <EternityCanvas />

      {/* Centered semantic wordmark cleanly in front of the rings */}
      <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-6">
        <h1 className="eternity-wordmark text-center text-[clamp(2.4rem,7.2vw,6.2rem)] leading-none select-none">
          ETERNITY
        </h1>
      </div>
    </main>
  );
}

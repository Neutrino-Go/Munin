'use strict';

function installStaticRendererGlobals() {
  globalThis.document = { documentElement: {}, addEventListener() {} };
  globalThis.window = { addEventListener() {} };
  // renderView returns markup here without mounting or observing a live document.
  globalThis.MutationObserver = class MutationObserver {
    observe(target) {
      if (target !== document.documentElement) {
        throw new TypeError('Static renderer fixture expected the document root');
      }
    }
  };
}

module.exports = { installStaticRendererGlobals };

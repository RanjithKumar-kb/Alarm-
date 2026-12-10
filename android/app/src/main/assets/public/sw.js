/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "cc44430796e4bbd5b3021c5f5c6d1615"
  }, {
    "url": "pwa-512x512.png",
    "revision": "4326f380b67aa4a35387f3d36ba5358a"
  }, {
    "url": "pwa-192x192.png",
    "revision": "3e1f0f91584ef431573b1d4905cc4546"
  }, {
    "url": "index.html",
    "revision": "5a1d58e4cfb5f19a2c523cfaffe7da57"
  }, {
    "url": "icon.svg",
    "revision": "9a41bacbdbd63cdc1fd8448ff8d3c2f1"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "2503011e9e0d92df9d688e024f00a259"
  }, {
    "url": "src/assets/images/morning_sunrise_hero_1796888454967.jpg",
    "revision": "b49bb1bdb03fb9a1447883ace2a5c70e"
  }, {
    "url": "src/assets/images/filter_coffee_challenge_1796888456590.jpg",
    "revision": "1642536e4d2ded88d12db4fc34a67713"
  }, {
    "url": "src/assets/images/auntie_portrait_1796888454717.jpg",
    "revision": "e5f3fa43cc5f3c826d07b1fa1e0f9a31"
  }, {
    "url": "audio/auntie-wake_up.wav",
    "revision": "754666d037615a48fd77301d174807c8"
  }, {
    "url": "audio/auntie-tamil.wav",
    "revision": "14f0a166330c7be2d2f801257c522fef"
  }, {
    "url": "audio/auntie-snooze.wav",
    "revision": "93caf42066a8d2a494db6ddf81656db8"
  }, {
    "url": "audio/auntie-routine.wav",
    "revision": "59d7e4d2995c68e2f6115c88834acf01"
  }, {
    "url": "audio/auntie-fitness.wav",
    "revision": "f906da819591617b0dd190a37e928bba"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/index-BzjfHFB4.css",
    "revision": null
  }, {
    "url": "assets/index-Bb1z4dS9.js",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "2503011e9e0d92df9d688e024f00a259"
  }, {
    "url": "icon.svg",
    "revision": "9a41bacbdbd63cdc1fd8448ff8d3c2f1"
  }, {
    "url": "pwa-192x192.png",
    "revision": "3e1f0f91584ef431573b1d4905cc4546"
  }, {
    "url": "pwa-512x512.png",
    "revision": "4326f380b67aa4a35387f3d36ba5358a"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "cc44430796e4bbd5b3021c5f5c6d1615"
  }, {
    "url": "manifest.webmanifest",
    "revision": "e4a18ab9a61f2e628537afb6719d2bca"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("/index.html"), {
    denylist: [/^\/api\//]
  }));
  workbox.registerRoute(/^\/src\/assets\/images\/.*/i, new workbox.CacheFirst({
    "cacheName": "app-images-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 20,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));

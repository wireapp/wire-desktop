/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see http://www.gnu.org/licenses/.
 *
 */

import {BrowserWindow} from 'electron';

import {ok, strictEqual} from 'node:assert';
import {resolve} from 'node:path';

describe('Electron renderer bundle', function () {
  this.timeout(15000);

  it('loads the application and its generated stylesheet from the renderer HTML', async () => {
    const rendererWindow = new BrowserWindow({
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        partition: 'renderer-smoke-test',
        sandbox: true,
      },
    });
    const rendererErrors: string[] = [];

    rendererWindow.webContents.on('console-message', messageDetails => {
      rendererErrors.push(`${messageDetails.level}: ${messageDetails.message}`);
    });
    rendererWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
      rendererErrors.push(`${errorCode}: ${errorDescription} (${validatedURL})`);
    });

    try {
      await rendererWindow.loadFile(resolve('electron/renderer/index.html'), {
        query: {env: 'https://example.test'},
      });

      const applicationMounted = await rendererWindow.webContents.executeJavaScript(`new Promise(resolve => {
        const applicationRoot = document.getElementById('root');
        if (applicationRoot?.firstElementChild) {
          resolve(true);
          return;
        }

        const observer = new MutationObserver(() => {
          if (applicationRoot?.firstElementChild) {
            observer.disconnect();
            window.clearTimeout(timeoutId);
            resolve(true);
          }
        });
        observer.observe(applicationRoot, {childList: true, subtree: true});

        const timeoutId = window.setTimeout(() => {
          observer.disconnect();
          resolve(applicationRoot?.firstElementChild !== null && applicationRoot?.firstElementChild !== undefined);
        }, 5000);
      })`);

      const rendererState = await rendererWindow.webContents.executeJavaScript(`(() => {
        const applicationRoot = document.getElementById('root');
        const rendererStylesheet = Array.from(document.styleSheets).find(stylesheet =>
          stylesheet.href?.endsWith('/dist/bundle.css'),
        );

        return {
          applicationMounted: applicationRoot?.firstElementChild !== null && applicationRoot?.firstElementChild !== undefined,
          bodyMargin: getComputedStyle(document.body).margin,
          stylesheetRuleCount: rendererStylesheet?.cssRules.length ?? 0,
        };
      })()`);

      strictEqual(
        applicationMounted && rendererState.applicationMounted,
        true,
        JSON.stringify({rendererErrors, rendererState}, null, 2),
      );
      strictEqual(rendererState.bodyMargin, '0px');
      ok(rendererState.stylesheetRuleCount > 0);
    } finally {
      rendererWindow.destroy();
    }
  });
});

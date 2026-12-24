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

import {app, globalShortcut, Menu, MenuItemConstructorOptions} from 'electron';
import {fake, replace, restore} from 'sinon';
import {Result} from 'true-myth';

import * as assert from 'assert';

import {createMenu, registerGlobalShortcuts, unregisterGlobalShortcuts} from './system';

import {createLogArchiveDownloadAction, createWebViewLogArchiveDownloadHandler} from '../lib/logArchiveDownload';
import * as locale from '../locale';
import de from '../locale/de-DE.json';
import en from '../locale/en-US.json';
import * as EnvironmentUtil from '../runtime/EnvironmentUtil';
import type {WebViewIpcEvent} from '../runtime/webViewIpcAuthorization';
import {config} from '../settings/config';

const supportedPlatforms = [
  {name: 'Windows', platform: {IS_WINDOWS: true, IS_MAC_OS: false}},
  {name: 'macOS', platform: {IS_WINDOWS: false, IS_MAC_OS: true}},
];

function collectMenuAccelerators(menuItems: MenuItemConstructorOptions[]): string[] {
  return menuItems.flatMap(menuItem => {
    const menuItemAccelerators = typeof menuItem.accelerator === 'string' ? [menuItem.accelerator] : [];
    const submenuAccelerators = Array.isArray(menuItem.submenu)
      ? collectMenuAccelerators(menuItem.submenu as MenuItemConstructorOptions[])
      : [];

    return [...menuItemAccelerators, ...submenuAccelerators];
  });
}

describe('system menu shortcuts', () => {
  afterEach(() => restore());

  for (const supportedPlatform of supportedPlatforms) {
    it(`registers and unregisters the shared shortcuts on ${supportedPlatform.name}`, () => {
      replace(EnvironmentUtil, 'platform', supportedPlatform.platform);
      const registerShortcut = fake();
      const unregisterAllShortcuts = fake();
      replace(globalShortcut, 'register', registerShortcut as any);
      replace(globalShortcut, 'unregisterAll', unregisterAllShortcuts as any);

      registerGlobalShortcuts();
      unregisterGlobalShortcuts();

      const actualAccelerators = registerShortcut.getCalls().map(call => call.args[0]);
      const expectedAccelerators = [
        'CmdOrCtrl+Alt+M',
        ...Array.from({length: config.maximumAccounts}, (_unused, index) => `CmdOrCtrl+${index + 1}`),
      ];
      assert.deepStrictEqual(actualAccelerators, expectedAccelerators);
      assert.strictEqual(unregisterAllShortcuts.callCount, 1);
    });
  }

  it('keeps the native menu accelerators for the current supported platform', function () {
    if (!EnvironmentUtil.platform.IS_MAC_OS && !EnvironmentUtil.platform.IS_WINDOWS) {
      this.skip();
    }

    const buildMenu = fake();
    replace(Menu, 'buildFromTemplate', buildMenu as any);

    createMenu(false, async () => 'cancelled');

    const actualAccelerators = collectMenuAccelerators(buildMenu.firstCall.args[0] as MenuItemConstructorOptions[]);
    if (EnvironmentUtil.platform.IS_MAC_OS) {
      assert.ok(actualAccelerators.includes('Command+Q'));
      assert.ok(actualAccelerators.includes('Command+,'));
      assert.ok(actualAccelerators.includes('Command+['));
      assert.ok(actualAccelerators.includes('Command+]'));
      assert.strictEqual(actualAccelerators.includes('Alt+Left'), false);
      assert.strictEqual(actualAccelerators.includes('Alt+Right'), false);
    } else {
      assert.ok(actualAccelerators.includes('Alt+F4'));
      assert.ok(actualAccelerators.includes('Ctrl+,'));
      assert.ok(actualAccelerators.includes('Alt+Left'));
      assert.ok(actualAccelerators.includes('Alt+Right'));
      assert.strictEqual(actualAccelerators.includes('Command+['), false);
      assert.strictEqual(actualAccelerators.includes('Command+]'), false);
    }
    assert.strictEqual(actualAccelerators.includes('Ctrl+Q'), false);
    assert.strictEqual(actualAccelerators.includes('Ctrl+Alt+M'), false);
  });

  it('shares one archive action between the real Help menu and an authorized WebView request', async () => {
    const archiveWriteStarted = Promise.withResolvers<void>();
    const archiveWriteCompletion = Promise.withResolvers<void>();
    let chooserCount = 0;
    let archiveWriteCount = 0;
    const downloadArchive = createLogArchiveDownloadAction({
      chooseDestinationPath() {
        chooserCount += 1;
        return Promise.resolve(Result.ok('logs.zip'));
      },
      writeArchive() {
        archiveWriteCount += 1;
        archiveWriteStarted.resolve();
        return archiveWriteCompletion.promise;
      },
      reportFailure() {
        assert.fail('The shared export should not fail.');
      },
    });
    const sender = {
      id: 1,
      hostWebContents: {},
      mainFrame: {url: 'https://app.example.com'},
      isDestroyed() {
        return false;
      },
    };
    const trustedEvent: WebViewIpcEvent = {sender, senderFrame: sender.mainFrame};
    const handleWebViewRequest = createWebViewLogArchiveDownloadHandler({
      authorizeWebView(event) {
        return event === trustedEvent;
      },
      downloadArchive,
    });
    const menu = createMenu(false, downloadArchive);
    const helpMenuItem = menu.items.find(menuItem => menuItem.role === 'help');
    assert.ok(helpMenuItem?.submenu);
    const downloadMenuItem = helpMenuItem.submenu.items.find(
      menuItem => menuItem.label === locale.getText('menuDownloadDebugLogs'),
    );
    assert.ok(downloadMenuItem);

    downloadMenuItem.click(undefined, undefined, {} as KeyboardEvent);
    await archiveWriteStarted.promise;
    const webViewRequest = handleWebViewRequest(trustedEvent);
    assert.strictEqual(webViewRequest, downloadArchive());

    archiveWriteCompletion.resolve();
    assert.strictEqual(await webViewRequest, 'saved');
    assert.strictEqual(chooserCount, 1);
    assert.strictEqual(archiveWriteCount, 1);
  });
});

describe('system menu locale', () => {
  afterEach(() => restore());

  function buildMenuTemplate(): MenuItemConstructorOptions[] {
    const buildMenu = fake();
    replace(Menu, 'buildFromTemplate', buildMenu as any);
    createMenu(false, async () => 'cancelled');
    const template = buildMenu.firstCall.args[0] as MenuItemConstructorOptions[];
    restore();
    return template;
  }

  function findTopLevelMenu(template: MenuItemConstructorOptions[], label: string) {
    return template.find(menuItem => menuItem.label === `&${label}`);
  }

  it('uses the system locale at the time the menu is created', function () {
    if (!EnvironmentUtil.platform.IS_MAC_OS && !EnvironmentUtil.platform.IS_WINDOWS) {
      this.skip();
    }

    // The menu module was already imported with the default locale, the system locale only changes afterwards
    replace(app, 'getLocale', fake.returns('de-DE'));
    const buildMenu = fake();
    replace(Menu, 'buildFromTemplate', buildMenu as any);

    createMenu(false, async () => 'cancelled');

    const template = buildMenu.firstCall.args[0] as MenuItemConstructorOptions[];
    const conversationMenu = findTopLevelMenu(template, de.menuConversation);
    assert.ok(conversationMenu, 'the conversation menu is labelled in German');
    assert.ok(findTopLevelMenu(template, de.menuEdit), 'the edit menu is labelled in German');
    assert.strictEqual(findTopLevelMenu(template, en.menuConversation), undefined);

    const conversationLabels = (conversationMenu.submenu as MenuItemConstructorOptions[]).map(item => item.label);
    assert.ok(conversationLabels.includes(de.menuStart));
  });

  it('does not accumulate window menu entries when the menu is created repeatedly', function () {
    if (!EnvironmentUtil.platform.IS_MAC_OS && !EnvironmentUtil.platform.IS_WINDOWS) {
      this.skip();
    }

    const countWindowMenuItems = (template: MenuItemConstructorOptions[]) => {
      const windowMenu = template.find(menuItem => menuItem.role === 'window');
      return (windowMenu?.submenu as MenuItemConstructorOptions[]).length;
    };

    assert.strictEqual(countWindowMenuItems(buildMenuTemplate()), countWindowMenuItems(buildMenuTemplate()));
  });
});

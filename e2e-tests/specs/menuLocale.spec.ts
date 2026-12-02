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

import path from 'node:path';

import de from '../../electron/src/locale/de-DE.json';
import {expect, test} from '../fixtures';
import {conversationsSidebar} from '../poms/webapp/conversationsSidebar.page';
import {LOGIN_TIMEOUT} from '../poms/webapp/login.page';

type MenuNode = {label: string; checked: boolean; type: string; submenu?: MenuNode[]};

// Optional: directory to write screenshots of the menu and app to, e.g. for bug reports
const screenshotDir = process.env.MENU_LOCALE_SCREENSHOT_DIR;

const stripMnemonic = (label: string) => label.replace(/^&/, '');

const renderMenuAsHtml = (menu: MenuNode[]): string => {
  const renderItems = (items: MenuNode[]): string =>
    `<ul>${items
      .map(
        item =>
          `<li>${item.checked ? '✓ ' : ''}${stripMnemonic(item.label)}${
            item.submenu ? renderItems(item.submenu) : ''
          }</li>`,
      )
      .join('')}</ul>`;

  return `<html><body style="font-family: -apple-system, sans-serif; font-size: 13px; display: flex; gap: 24px; padding: 16px">
    ${menu.map(top => `<div><b>${stripMnemonic(top.label)}</b>${renderItems(top.submenu ?? [])}</div>`).join('')}
  </body></html>`;
};

// A fresh profile has no saved locale override, so the app has to follow the system locale (simulated via --lang)
test.use({appOptions: {env: process.env.WEBAPP_URL, lang: 'de'}});

test('The application menu follows a German system locale', async ({app, createTeam, os}) => {
  test.skip(os !== 'macOS' || process.platform !== 'darwin', 'Checks the macOS menu layout');

  const team = await createTeam('Menu Locale Team');

  await test.step('User logs in', async () => {
    // The shared login POMs match English button names, the webapp is German here so use test ids instead
    await app.page.locator('#sso-code-email').fill(team.owner.email);
    await app.page.getByTestId('do-sso-sign-in').click();
    await app.page.getByTestId('enter-password').fill(team.owner.password);
    await app.page.getByTestId('do-sign-in').click();
    await conversationsSidebar(app.page).userAvatar.waitFor({state: 'visible', timeout: LOGIN_TIMEOUT});
  });

  const menu: MenuNode[] = await app.evaluate(({Menu}) => {
    const walk = (menuToWalk: Electron.Menu): MenuNode[] =>
      menuToWalk.items
        .filter(item => item.type !== 'separator')
        .map(item => ({
          label: item.label,
          checked: item.checked,
          type: item.type,
          submenu: item.submenu ? walk(item.submenu) : undefined,
        }));
    const applicationMenu = Menu.getApplicationMenu();
    return applicationMenu ? walk(applicationMenu) : [];
  });

  if (screenshotDir) {
    await test.step('Capture screenshots', async () => {
      await app.page.screenshot({path: path.join(screenshotDir, 'webapp.png')});

      // Render the menu tree read from the main process into a separate window of the app
      const [menuPage] = await Promise.all([
        app.waitForEvent('window'),
        app.evaluate(({BrowserWindow}, html) => {
          const menuWindow = new BrowserWindow({width: 1400, height: 700, show: true});
          void menuWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
        }, renderMenuAsHtml(menu)),
      ]);
      await menuPage.waitForLoadState();
      await menuPage.screenshot({path: path.join(screenshotDir, 'application-menu.png'), fullPage: true});
      await menuPage.close();
    });
  }

  await test.step('The webapp is loaded in German', async () => {
    expect(new URL(app.page.url()).searchParams.get('hl')).toBe('de');
  });

  await test.step('The language submenu has German selected', async () => {
    const languageMenu = menu
      .flatMap(top => top.submenu ?? [])
      .find(item => item.submenu?.some(language => language.label === 'Deutsch'));
    expect(languageMenu?.submenu?.find(item => item.checked)?.label).toBe('Deutsch');
    expect(languageMenu?.label).toBe(de.menuLocale);
  });

  await test.step('The menu labels are German', async () => {
    // Internal builds append an untranslated developer menu, so only check the regular menus
    const topLevelLabels = menu.slice(1, 5).map(item => stripMnemonic(item.label));
    expect(topLevelLabels).toEqual([de.menuConversation, de.menuEdit, de.menuWindow, de.menuHelp]);

    const conversationLabels = menu[1].submenu?.map(item => item.label);
    expect(conversationLabels).toContain(de.menuStart);
  });
});

/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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

import autoLaunch from 'auto-launch';
import {dialog, globalShortcut, ipcMain, Menu, MenuItemConstructorOptions} from 'electron';

import * as path from 'path';

import {EVENT_TYPE} from '../lib/eventType';
import type {LogArchiveDownloadAction} from '../lib/logArchiveDownload';
import * as locale from '../locale';
import {getLogger} from '../logging/getLogger';
import * as EnvironmentUtil from '../runtime/EnvironmentUtil';
import * as lifecycle from '../runtime/lifecycle';
import {config} from '../settings/config';
import {settings} from '../settings/ConfigurationPersistence';
import {SettingsType} from '../settings/SettingsType';
import {WindowManager} from '../window/WindowManager';
import {openExternal, sendToWebContents} from '../window/WindowUtil';

const logger = getLogger(path.basename(__filename));

const launcher = new autoLaunch({
  isHidden: true,
  name: config.name,
  path: process.execPath,
});

const separatorTemplate: MenuItemConstructorOptions = {
  type: 'separator',
};

const createLanguageTemplate = (languageCode: locale.SupportedI18nLanguage): MenuItemConstructorOptions => {
  return {
    click: () => changeLocale(languageCode),
    label: locale.SUPPORTED_LANGUAGES[languageCode],
    type: 'radio',
  };
};

const createLanguageSubmenu = (): MenuItemConstructorOptions[] => {
  return Object.keys(locale.SUPPORTED_LANGUAGES).map(supportedLanguage =>
    createLanguageTemplate(supportedLanguage as locale.SupportedI18nLanguage),
  );
};

const createLocaleTemplate = (): MenuItemConstructorOptions => ({
  label: locale.getText('menuLocale'),
  submenu: createLanguageSubmenu(),
});

const createAboutTemplate = (): MenuItemConstructorOptions => ({
  click: () => ipcMain.emit(EVENT_TYPE.ABOUT.SHOW),
  label: locale.getText('menuAbout'),
});

const createSignOutTemplate = (): MenuItemConstructorOptions => ({
  click: (_menuItem, baseWindow) =>
    sendToWebContents(baseWindow, EVENT_TYPE.UI.SYSTEM_MENU, EVENT_TYPE.ACTION.SIGN_OUT),
  label: locale.getText('menuSignOut'),
});

const createSpellingTemplate = (): MenuItemConstructorOptions => ({
  checked: settings.restore(SettingsType.ENABLE_SPELL_CHECKING, true),
  click: () => toggleSpellChecking(),
  label: locale.getText('menuEnableSpellChecking'),
  type: 'checkbox',
});

const createConversationTemplate = (): MenuItemConstructorOptions => ({
  label: `&${locale.getText('menuConversation')}`,
  submenu: [
    {
      accelerator: 'CmdOrCtrl+N',
      click: (_menuItem, baseWindow) =>
        sendToWebContents(baseWindow, EVENT_TYPE.UI.SYSTEM_MENU, EVENT_TYPE.CONVERSATION.START),
      label: locale.getText('menuStart'),
    },
    {
      accelerator: 'CmdOrCtrl+K',
      click: (_menuItem, baseWindow) =>
        sendToWebContents(baseWindow, EVENT_TYPE.UI.SYSTEM_MENU, EVENT_TYPE.CONVERSATION.SEARCH),
      label: locale.getText('menuSearch'),
    },
    separatorTemplate,
    {
      click: (_menuItem, baseWindow) =>
        sendToWebContents(baseWindow, EVENT_TYPE.UI.SYSTEM_MENU, EVENT_TYPE.CONVERSATION.PING),
      label: locale.getText('menuPing'),
    },
    {
      click: (_menuItem, baseWindow) =>
        sendToWebContents(baseWindow, EVENT_TYPE.UI.SYSTEM_MENU, EVENT_TYPE.CONVERSATION.CALL),
      label: locale.getText('menuCall'),
    },
    {
      click: (_menuItem, baseWindow) =>
        sendToWebContents(baseWindow, EVENT_TYPE.UI.SYSTEM_MENU, EVENT_TYPE.CONVERSATION.VIDEO_CALL),
      label: locale.getText('menuVideoCall'),
    },
    separatorTemplate,
    {
      accelerator: 'CmdOrCtrl+I',
      click: (_menuItem, baseWindow) =>
        sendToWebContents(baseWindow, EVENT_TYPE.UI.SYSTEM_MENU, EVENT_TYPE.CONVERSATION.PEOPLE),
      label: locale.getText('menuPeople'),
    },
    {
      accelerator: 'Shift+CmdOrCtrl+K',
      click: (_menuItem, baseWindow) =>
        sendToWebContents(baseWindow, EVENT_TYPE.UI.SYSTEM_MENU, EVENT_TYPE.CONVERSATION.ADD_PEOPLE),
      label: locale.getText('menuAddPeople'),
    },
    separatorTemplate,
    {
      accelerator: 'CmdOrCtrl+D',
      click: (_menuItem, baseWindow) =>
        sendToWebContents(baseWindow, EVENT_TYPE.UI.SYSTEM_MENU, EVENT_TYPE.CONVERSATION.ARCHIVE),
      label: locale.getText('menuArchive'),
    },
    {
      click: (_menuItem, baseWindow) =>
        sendToWebContents(baseWindow, EVENT_TYPE.UI.SYSTEM_MENU, EVENT_TYPE.CONVERSATION.DELETE),
      label: locale.getText('menuDelete'),
    },
  ],
});

const showWireTemplate: MenuItemConstructorOptions = {
  accelerator: 'Alt+CmdOrCtrl+1',
  click: () => WindowManager.getPrimaryWindow()?.show(),
  label: `&${config.name}`,
};

const createToggleMenuTemplate = (): MenuItemConstructorOptions => ({
  checked: settings.restore(SettingsType.SHOW_MENU_BAR, true),
  click: () => toggleMenuBar(),
  label: locale.getText('menuShowHide'),
  type: 'checkbox',
});

const createToggleFullScreenTemplate = (): MenuItemConstructorOptions => ({
  accelerator: EnvironmentUtil.platform.IS_MAC_OS ? 'Alt+Command+F' : 'F11',
  click: () => {
    const mainBrowserWindow = WindowManager.getPrimaryWindow();

    if (mainBrowserWindow) {
      mainBrowserWindow.setFullScreen(!mainBrowserWindow.isFullScreen());
    }
  },
  label: locale.getText('menuFullScreen'),
  type: 'checkbox',
});

const createToggleAutoLaunchTemplate = (): MenuItemConstructorOptions => ({
  checked: settings.restore(SettingsType.AUTO_LAUNCH, false),
  click: () => {
    const shouldAutoLaunch = !settings.restore(SettingsType.AUTO_LAUNCH);
    settings.save(SettingsType.AUTO_LAUNCH, shouldAutoLaunch);
    return shouldAutoLaunch ? launcher.enable() : launcher.disable();
  },
  label: locale.getText('menuStartup'),
  type: 'checkbox',
});

const createEditTemplate = (): MenuItemConstructorOptions => ({
  label: `&${locale.getText('menuEdit')}`,
  submenu: [
    {
      accelerator: 'CmdOrCtrl+Z',
      click: (_menuItem, baseWindow) => sendToWebContents(baseWindow, EVENT_TYPE.EDIT.UNDO),
      label: locale.getText('menuUndo'),
    },
    {
      accelerator: 'Shift+CmdOrCtrl+Z',
      click: (_menuItem, baseWindow) => sendToWebContents(baseWindow, EVENT_TYPE.EDIT.REDO),
      label: locale.getText('menuRedo'),
    },
    separatorTemplate,
    {
      accelerator: 'CmdOrCtrl+X',
      click: (_menuItem, baseWindow) => sendToWebContents(baseWindow, EVENT_TYPE.EDIT.CUT),
      label: locale.getText('menuCut'),
    },
    {
      accelerator: 'CmdOrCtrl+C',
      click: (_menuItem, baseWindow) => sendToWebContents(baseWindow, EVENT_TYPE.EDIT.COPY),
      label: locale.getText('menuCopy'),
    },
    {
      accelerator: 'CmdOrCtrl+V',
      click: (_menuItem, baseWindow) => sendToWebContents(baseWindow, EVENT_TYPE.EDIT.PASTE),
      label: locale.getText('menuPaste'),
    },
    separatorTemplate,
    {
      accelerator: 'CmdOrCtrl+A',
      click: (_menuItem, baseWindow) => sendToWebContents(baseWindow, EVENT_TYPE.EDIT.SELECT_ALL),
      label: locale.getText('menuSelectAll'),
    },
  ],
});

const createWindowTemplate = (): MenuItemConstructorOptions => ({
  label: `&${locale.getText('menuWindow')}`,
  role: 'window',
  submenu: [
    {
      label: locale.getText('menuMinimize'),
      role: 'minimize',
    },
    {
      label: locale.getText('menuClose'),
      role: 'close',
    },
    separatorTemplate,
    {
      accelerator: EnvironmentUtil.platform.IS_MAC_OS ? 'Alt+Cmd+Up' : 'Alt+Shift+Up',
      click: (_menuItem, baseWindow) =>
        sendToWebContents(baseWindow, EVENT_TYPE.UI.SYSTEM_MENU, EVENT_TYPE.CONVERSATION.SHOW_NEXT),
      label: locale.getText('menuNextConversation'),
    },
    {
      accelerator: EnvironmentUtil.platform.IS_MAC_OS ? 'Alt+Cmd+Down' : 'Alt+Shift+Down',
      click: (_menuItem, baseWindow) =>
        sendToWebContents(baseWindow, EVENT_TYPE.UI.SYSTEM_MENU, EVENT_TYPE.CONVERSATION.SHOW_PREVIOUS),
      label: locale.getText('menuPreviousConversation'),
    },
    separatorTemplate,
    {
      accelerator: EnvironmentUtil.platform.IS_MAC_OS ? 'Command+[' : 'Alt+Left',
      click: (_menuItem, baseWindow) => sendToWebContents(baseWindow, EVENT_TYPE.WRAPPER.GO_BACK),
      label: locale.getText('menuGoBack'),
    },
    {
      accelerator: EnvironmentUtil.platform.IS_MAC_OS ? 'Command+]' : 'Alt+Right',
      click: (_menuItem, baseWindow) => sendToWebContents(baseWindow, EVENT_TYPE.WRAPPER.GO_FORWARD),
      label: locale.getText('menuGoForward'),
    },
  ],
});

function createDownloadLogsTemplate(downloadLogArchive: LogArchiveDownloadAction): MenuItemConstructorOptions {
  return {
    click() {
      return downloadLogArchive();
    },
    label: locale.getText('menuDownloadDebugLogs'),
  };
}

function createHelpTemplate(downloadLogArchive: LogArchiveDownloadAction): MenuItemConstructorOptions {
  return {
    label: `&${locale.getText('menuHelp')}`,
    role: 'help',
    submenu: [
      {
        click() {
          return openExternal(config.legalUrl, true);
        },
        label: locale.getText('menuLegal'),
      },
      {
        click() {
          return openExternal(config.supportUrl, true);
        },
        label: locale.getText('menuSupport'),
      },
      {
        click() {
          return openExternal(EnvironmentUtil.web.getWebsiteUrl(), true);
        },
        label: locale.getText('menuAppURL'),
      },
      createDownloadLogsTemplate(downloadLogArchive),
    ],
  };
}

const createDarwinTemplate = (): MenuItemConstructorOptions => ({
  label: `&${config.name}`,
  submenu: [
    createAboutTemplate(),
    separatorTemplate,
    {
      accelerator: 'Command+,',
      click: (_menuItem, baseWindow) =>
        sendToWebContents(baseWindow, EVENT_TYPE.UI.SYSTEM_MENU, EVENT_TYPE.PREFERENCES.SHOW),
      label: locale.getText('menuPreferences'),
    },
    separatorTemplate,
    createLocaleTemplate(),
    {
      label: locale.getText('menuServices'),
      role: 'services',
      submenu: [],
    },
    separatorTemplate,
    {
      label: locale.getText('menuHideApp'),
      role: 'hide',
    },
    {
      label: locale.getText('menuHideOthers'),
      role: 'hideOthers',
    },
    {
      label: locale.getText('menuShowAll'),
      role: 'unhide',
    },
    separatorTemplate,
    createSpellingTemplate(),
    separatorTemplate,
    createSignOutTemplate(),
    {
      accelerator: 'Command+Q',
      click: () => lifecycle.quit(),
      label: locale.getText('menuQuit'),
    },
  ],
});

const createWin32Template = (): MenuItemConstructorOptions => ({
  label: `&${config.name}`,
  submenu: [
    {
      accelerator: 'Ctrl+,',
      click: (_menuItem, baseWindow) =>
        sendToWebContents(baseWindow, EVENT_TYPE.UI.SYSTEM_MENU, EVENT_TYPE.PREFERENCES.SHOW),
      label: locale.getText('menuSettings'),
    },
    createLocaleTemplate(),
    createToggleAutoLaunchTemplate(),
    separatorTemplate,
    createSpellingTemplate(),
    separatorTemplate,
    createSignOutTemplate(),
    {
      accelerator: 'Alt+F4',
      click: () => lifecycle.quit(),
      label: locale.getText('menuQuit'),
    },
  ],
});

const processMenu = (template: Iterable<MenuItemConstructorOptions>, language: locale.SupportedI18nLanguage): void => {
  for (const item of template) {
    if (item.submenu) {
      processMenu(item.submenu as Iterable<MenuItemConstructorOptions>, language);
    }

    if (locale.SUPPORTED_LANGUAGES[language] === item.label) {
      item.checked = true;
    }
  }
};

const showRestartMessageBox = async () => {
  const {response} = await dialog.showMessageBox({
    buttons: [
      locale.getText('restartLater'),
      EnvironmentUtil.platform.IS_MAC_OS ? locale.getText('menuQuit') : locale.getText('restartNow'),
    ],
    message: locale.getText('restartLocale'),
    title: locale.getText('restartNeeded'),
    type: 'info',
  });
  if (response === 1) {
    await (EnvironmentUtil.platform.IS_MAC_OS ? lifecycle.quit() : lifecycle.relaunch());
  }
};

const changeLocale = async (language: locale.SupportedI18nLanguage): Promise<void> => {
  locale.setLocale(language);
  await showRestartMessageBox();
};

export function createMenu(isFullScreen: boolean, downloadLogArchive: LogArchiveDownloadAction): Menu {
  const helpTemplate = createHelpTemplate(downloadLogArchive);
  const windowTemplate = createWindowTemplate();
  const menuTemplate = [createConversationTemplate(), createEditTemplate(), windowTemplate, helpTemplate];

  if (EnvironmentUtil.platform.IS_MAC_OS) {
    menuTemplate.unshift(createDarwinTemplate());
    const toggleFullScreenTemplate = createToggleFullScreenTemplate();
    toggleFullScreenTemplate.checked = isFullScreen;
    if (Array.isArray(windowTemplate.submenu)) {
      windowTemplate.submenu.push(separatorTemplate, showWireTemplate, separatorTemplate, toggleFullScreenTemplate);
    }
  }

  if (EnvironmentUtil.platform.IS_WINDOWS) {
    menuTemplate.unshift(createWin32Template());
    windowTemplate.label = locale.getText('menuView');
    if (Array.isArray(windowTemplate.submenu)) {
      windowTemplate.submenu.unshift(createToggleMenuTemplate(), separatorTemplate);
    }
  }

  if (!EnvironmentUtil.platform.IS_MAC_OS) {
    if (Array.isArray(helpTemplate.submenu)) {
      helpTemplate.submenu.push(separatorTemplate, createAboutTemplate());
    }
  }

  processMenu(menuTemplate, locale.getCurrent());
  return Menu.buildFromTemplate(menuTemplate);
}

export const toggleMenuBar = (): void => {
  const mainBrowserWindow = WindowManager.getPrimaryWindow();

  if (mainBrowserWindow) {
    const autoHide = mainBrowserWindow.isMenuBarAutoHide();
    mainBrowserWindow.setAutoHideMenuBar(!autoHide);
    mainBrowserWindow.setMenuBarVisibility(autoHide);
    settings.save(SettingsType.SHOW_MENU_BAR, autoHide);
  }
};

export const toggleSpellChecking = async (): Promise<void> => {
  const enableSpellChecking = settings.restore(SettingsType.ENABLE_SPELL_CHECKING, true);
  settings.save(SettingsType.ENABLE_SPELL_CHECKING, !enableSpellChecking);
  await showRestartMessageBox();
};

export const registerGlobalShortcuts = (): void => {
  const muteAccelerator = 'CmdOrCtrl+Alt+M';
  logger.info(`Registering global mute shortcut "${muteAccelerator}" ...`);

  globalShortcut.register(muteAccelerator, () =>
    WindowManager.sendActionToPrimaryWindow(EVENT_TYPE.UI.SYSTEM_MENU, EVENT_TYPE.CONVERSATION.TOGGLE_MUTE),
  );

  Array.from({length: config.maximumAccounts}, (_key, index) => {
    const switchAccelerator = `CmdOrCtrl+${index + 1}`;
    logger.info(`Registering global account switching shortcut "${switchAccelerator}" ...`);

    globalShortcut.register(switchAccelerator, () => {
      WindowManager.sendActionToPrimaryWindow(EVENT_TYPE.ACTION.SWITCH_ACCOUNT, index);
    });
  });
};

export const unregisterGlobalShortcuts = (): void => {
  logger.info('Unregistering all global shortcuts ...');
  globalShortcut.unregisterAll();
};

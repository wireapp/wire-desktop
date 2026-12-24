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

import * as remoteMain from '@electron/remote/main';
import type {WallClock} from '@enormora/wall-clock/wall-clock';
import {
  app,
  dialog,
  BrowserWindow,
  BrowserWindowConstructorOptions,
  Event as ElectronEvent,
  ipcMain,
  Menu,
  WebContents,
  desktopCapturer,
  safeStorage,
  HandlerDetails,
} from 'electron';
import electronDl from 'electron-dl';
import windowStateKeeper from 'electron-window-state';
import fs from 'fs-extra';
import {getProxySettings} from 'get-proxy-settings';
import logdown from 'logdown';
import minimist from 'minimist';
import {Maybe} from 'true-myth';

import * as path from 'path';
import {URL, pathToFileURL} from 'url';

import {ValidationUtil} from '@wireapp/commons';
import {WebAppEvents} from '@wireapp/webapp-events';

import * as ProxyAuth from './auth/ProxyAuth';
import {registerWebAuthnAccountPicker} from './auth/WebAuthn';
import {getPictureInPictureCallWindowOptions, isPictureInPictureCallWindow} from './calling/PictureInPictureCall';
import {initializeFirstInstance} from './lib/applicationBootstrap';
import {
  attachTo as attachCertificateVerifyProcManagerTo,
  setCertificateVerifyProc,
} from './lib/CertificateVerifyProcManager';
import {CustomProtocolHandler} from './lib/CoreProtocol';
import {createDesktopAppConfig} from './lib/desktopAppConfig';
import type {DesktopAppConfig} from './lib/desktopAppConfig';
import {chooseLogDownloadPath, downloadImage} from './lib/download';
import {EVENT_TYPE} from './lib/eventType';
import {createFireAndForgetInvoker} from './lib/fireAndForgetInvoker';
import {forwardWrapperReloadRequest} from './lib/forwardWrapperReloadRequest';
import {deleteAccount} from './lib/LocalAccountDeletion';
import {createLogArchiveDownloadAction, createWebViewLogArchiveDownloadHandler} from './lib/logArchiveDownload';
import {getOpenGraphDataAsync} from './lib/openGraph';
import {showErrorDialog} from './lib/showDialog';
import {createWebappUrlWithLoggingCompatibility} from './lib/webappLoggingCompatibility';
import type {WebviewNavigationRequest} from './lib/WebviewNavigationTypes';
import * as locale from './locale';
import {
  runDesktopLogCleanup,
  writeBoundedConsoleLogMessage,
  writeBoundedJsonlLogMessage,
} from './logging/desktopLogWriter';
import {getLogger} from './logging/getLogger';
import {scheduleLogCleanup} from './logging/logCleanupScheduler';
import {exportLogs} from './logging/loggerUtils';
import {getLogDirectory, getWebViewApplicationLogPath, getWebViewLogPath} from './logging/logPaths';
import {initializeDesktopLogLifecycle} from './logging/logStartup';
import {registerRendererDiagnostics} from './logging/rendererDiagnostics';
import {createStructuredWebappLogger} from './logging/structuredWebappLogger';
import {createWebViewConsoleLogger} from './logging/webViewConsoleLogger';
import {getManagedConfig} from './managed/ManagedConfig';
import {developerMenu, openDevTools} from './menu/developer';
import * as systemMenu from './menu/system';
import {TrayHandler} from './menu/TrayHandler';
import {createAccountRemovalCoordinator} from './runtime/accountRemovalCoordinator';
import {getConfiguredPortableUserDataPath} from './runtime/configurePortableUserData';
import * as EnvironmentUtil from './runtime/EnvironmentUtil';
import * as lifecycle from './runtime/lifecycle';
import * as OriginValidator from './runtime/OriginValidator';
import type {InitialOriginAuthorization, NavigationOrigins} from './runtime/OriginValidator';
import {createWebViewIpcAuthorization} from './runtime/webViewIpcAuthorization';
import type {RegisteredWebViewContext} from './runtime/webViewIpcAuthorization';
import type {NavigationDecision} from './runtime/WebviewNavigation';
import {
  commitInitialOriginAfterSuccessfulLoad,
  createWebviewNavigationQueue,
  navigateWebviewDestination,
  registerNavigationEventHandlers,
} from './runtime/WebviewNavigation';
import {config} from './settings/config';
import {settings} from './settings/ConfigurationPersistence';
import {SettingsType} from './settings/SettingsType';
import {BrowserSingleSignOn} from './sso/BrowserSingleSignOn';
import {SingleSignOn} from './sso/SingleSignOn';
import {initMacAutoUpdater} from './update/macosAutoUpdater';
import {AboutWindow} from './window/AboutWindow';
import {ProxyPromptWindow} from './window/ProxyPromptWindow';
import {WindowManager} from './window/WindowManager';
import * as WindowUtil from './window/WindowUtil';

const MAIN_PROCESS_LOGGER_NAME = 'main.js';
const LOG_CLEANUP_INTERVAL_MILLISECONDS = 60 * 60 * 1_000;
const logger = getLogger(MAIN_PROCESS_LOGGER_NAME);
type WallClockModule = {
  readonly createDesktopWallClock: () => WallClock;
};
const wallClockModule = require('./runtime/wallClockLoader.mjs') as WallClockModule;
const wallClock = wallClockModule.createDesktopWallClock();
const downloadDesktopLogArchive = createLogArchiveDownloadAction({
  chooseDestinationPath() {
    return chooseLogDownloadPath(wallClock.currentDate);
  },
  writeArchive: exportLogs,
  reportFailure(error: unknown) {
    logger.error('Failed to download the desktop log archive.', error);
  },
});
const mainProcessFireAndForgetInvoker = createFireAndForgetInvoker({
  reportFailure(error: unknown): void {
    logger.error('Failed to execute a main-process background operation.', error);
  },
});
const configuredUserDataPath = getConfiguredPortableUserDataPath();

remoteMain.initialize();

const APP_PATH = path.join(app.getAppPath(), config.electronDirectory);
const INDEX_HTML = path.join(APP_PATH, 'renderer/index.html');
const PRELOAD_JS = path.join(APP_PATH, 'dist/preload/preload-app.js');
const PRELOAD_RENDERER_JS = path.join(APP_PATH, 'dist/preload/preload-webview.js');
const WRAPPER_CSS = path.join(APP_PATH, 'css/wrapper.css');
const ICON = path.join(APP_PATH, 'img/download-dialog/logo@2x.png');

const WINDOW_SIZE = {
  DEFAULT_HEIGHT: 768,
  DEFAULT_WIDTH: 1024,
  MIN_HEIGHT: 512,
  MIN_WIDTH: 398,
};

let proxyInfoArg: URL | undefined;

const customProtocolHandler = new CustomProtocolHandler();

// Config
const argv = minimist(process.argv.slice(1));
const fileBasedProxyConfig = settings.restore<string | undefined>(SettingsType.PROXY_SERVER_URL);

const startHidden = Boolean(argv[config.ARGUMENT.STARTUP] || argv[config.ARGUMENT.HIDDEN]);
const customDownloadPath = settings.restore<string | undefined>(SettingsType.DOWNLOAD_PATH);
const appHomePath = (path: string) => `${app.getPath('home')}\\${path}`;
const isInternalBuild = (): boolean => config.environment === 'internal';

if (customDownloadPath) {
  electronDl({
    directory: appHomePath(customDownloadPath),
    saveAs: false,
    onCompleted: () => {
      dialog.showMessageBox({
        type: 'none',
        icon: ICON,
        title: locale.getText('enforcedDownloadComplete'),
        message: locale.getText('enforcedDownloadMessage', {
          path: appHomePath(customDownloadPath) ?? app.getPath('downloads'),
        }),
        buttons: [locale.getText('enforcedDownloadButton')],
      });
    },
  });
}

if (argv[config.ARGUMENT.VERSION]) {
  console.info(config.version);
  app.exit();
}

logger.info(`Initializing ${config.name} v${config.version} ...`);

if (argv[config.ARGUMENT.PROXY_SERVER] || fileBasedProxyConfig) {
  try {
    proxyInfoArg = new URL(argv[config.ARGUMENT.PROXY_SERVER] || fileBasedProxyConfig);
    if (!argv[config.ARGUMENT.PROXY_SERVER] && fileBasedProxyConfig) {
      logger.info(`Using proxy server URL from "init.json": ${fileBasedProxyConfig}`);
      app.commandLine.appendSwitch('proxy-server', fileBasedProxyConfig);
    }
    if (!/^(https?|socks[45]):$/.test(proxyInfoArg.protocol)) {
      throw new Error('Invalid protocol for the proxy server specified.');
    }
    if (proxyInfoArg.origin === 'null') {
      proxyInfoArg = undefined;
      throw new Error('No protocol for the proxy server specified.');
    }
  } catch (error) {
    logger.error(`Could not parse authenticated proxy URL: "${(error as any).message}"`);
  }
}

const iconFileName = `logo.${EnvironmentUtil.platform.IS_WINDOWS ? 'ico' : 'png'}`;
const iconPath = path.join(APP_PATH, 'img', iconFileName);
// This needs to stay global, see
// https://github.com/electron/electron/blob/v4.2.12/docs/faq.md#my-apps-windowtray-disappeared-after-a-few-minutes
let tray: TrayHandler;

let isFullScreen = false;
let isQuitting = false;
let main: BrowserWindow;
let desktopAppConfig: DesktopAppConfig | undefined;
type WebviewNavigationContext = Omit<RegisteredWebViewContext, 'accountAccessRevoked' | 'contents'> & {
  contents: WebContents;
  accountAccessRevoked: boolean;
  initialOriginToPersist: Maybe<string>;
  navigationQueue: ReturnType<typeof createWebviewNavigationQueue>;
};

type InitialWebviewAttachmentAuthorization = {
  authorization: InitialOriginAuthorization;
  initialUrl: string;
};

type AssociateWebviewWithAccountParameters = {
  accountId: Maybe<string>;
  candidateUrl: string;
  webviewContents: WebContents;
};

const webviewNavigationContextsById = new Map<number, WebviewNavigationContext>();
const accountRemovalCoordinator = createAccountRemovalCoordinator();
const webViewIpcAuthorization = createWebViewIpcAuthorization({
  getRegisteredWebViewContext(senderId) {
    return Maybe.of(webviewNavigationContextsById.get(senderId));
  },
  getWrapperWebContents() {
    return Maybe.of(main?.webContents);
  },
  isAccountRemovalInProgress: accountRemovalCoordinator.isAccountRemovalInProgress,
});
const structuredWebappLogger = createStructuredWebappLogger({
  authorization: webViewIpcAuthorization,
  getCurrentDate() {
    return new Date();
  },
  writeBatch({accountId, date, records}) {
    return writeBoundedJsonlLogMessage({
      logFilePath: getWebViewApplicationLogPath({accountId, date, logDirectory: getLogDirectory()}),
      message: records.join('\n'),
    });
  },
});
const handleWebViewLogArchiveDownload = createWebViewLogArchiveDownloadHandler({
  authorizeWebView(event) {
    return webViewIpcAuthorization.authorizeWebView(event).isJust;
  },
  downloadArchive: downloadDesktopLogArchive,
});
// Electron supplies the guest WebContents only after will-attach-webview has authorized its initial src.
const initialWebviewAuthorizationsByAccountId = new Map<string, InitialWebviewAttachmentAuthorization>();

function getAccountIdFromWebviewUrl(urlString: string): Maybe<string> {
  try {
    const accountIds = new URL(urlString).searchParams.getAll('id');
    if (accountIds.length !== 1 || !ValidationUtil.isUUIDv4(accountIds[0])) {
      return Maybe.nothing<string>();
    }

    return Maybe.just(accountIds[0]);
  } catch {
    return Maybe.nothing<string>();
  }
}

function getTrustedOrigins(): unknown {
  return settings.restore<unknown>(SettingsType.TRUSTED_WEBAPP_ORIGINS, {});
}

function persistTrustedOrigin(accountId: string, origin: string): void {
  const trustedOrigins = OriginValidator.updateTrustedOrigin({
    accountId,
    origin,
    trustedOrigins: getTrustedOrigins(),
  });
  settings.save(SettingsType.TRUSTED_WEBAPP_ORIGINS, trustedOrigins);
  settings.persistToFile();
}

function forgetTrustedOriginForAccount(accountId: string): void {
  initialWebviewAuthorizationsByAccountId.delete(accountId);
  const trustedOrigins = OriginValidator.removeTrustedOrigin(accountId, getTrustedOrigins());
  settings.save(SettingsType.TRUSTED_WEBAPP_ORIGINS, trustedOrigins);
  settings.persistToFile();

  for (const entry of webviewNavigationContextsById.entries()) {
    const webviewContentsId = entry[0];
    const context = entry[1];
    if (context.accountId === accountId) {
      webviewNavigationContextsById.delete(webviewContentsId);
    }
  }
}

function getWebviewNavigationRequest(requestValue: unknown): Maybe<WebviewNavigationRequest> {
  if (typeof requestValue !== 'object' || requestValue === null || Array.isArray(requestValue)) {
    return Maybe.nothing<WebviewNavigationRequest>();
  }

  const request = requestValue as Record<string, unknown>;
  const accountId = request.accountId;
  const destinationUrl = request.destinationUrl;
  const webContentsId = request.webContentsId;
  if (
    typeof accountId !== 'string' ||
    typeof destinationUrl !== 'string' ||
    typeof webContentsId !== 'number' ||
    !Number.isSafeInteger(webContentsId) ||
    webContentsId < 1
  ) {
    return Maybe.nothing<WebviewNavigationRequest>();
  }

  return Maybe.just({accountId, destinationUrl, webContentsId});
}

function getConfiguredWebappUrl(): Maybe<string> {
  const configuredUrl = EnvironmentUtil.web.getWebappUrl();
  if (typeof configuredUrl !== 'string') {
    return Maybe.nothing<string>();
  }

  return Maybe.just(configuredUrl);
}

function getNavigationOrigins(webviewContentsId: number): NavigationOrigins {
  const context = Maybe.of(webviewNavigationContextsById.get(webviewContentsId));
  if (context.isNothing) {
    return {
      pendingOrigin: Maybe.nothing<string>(),
      trustedOrigin: Maybe.nothing<string>(),
    };
  }

  return {
    pendingOrigin: context.value.pendingOrigin,
    trustedOrigin: context.value.trustedOrigin,
  };
}

function logNavigationDecision(decision: NavigationDecision): void {
  logger.log('Privileged WebView navigation decision', decision.allowed, decision.kind, decision.destinationOrigin);
}

function associateWebviewWithAccount(parameters: AssociateWebviewWithAccountParameters): boolean {
  if (parameters.accountId.isNothing) {
    return false;
  }

  const existingContext = Maybe.of(webviewNavigationContextsById.get(parameters.webviewContents.id));
  if (existingContext.isJust) {
    const accountMatches = existingContext.value.accountId === parameters.accountId.value;
    const destinationIsAllowed = OriginValidator.isAllowedNavigation(
      parameters.candidateUrl,
      getNavigationOrigins(parameters.webviewContents.id),
    );
    return accountMatches && destinationIsAllowed;
  }

  const initialAuthorization = Maybe.of(initialWebviewAuthorizationsByAccountId.get(parameters.accountId.value));
  if (
    initialAuthorization.isNothing ||
    !OriginValidator.isMatchingWebviewUrl(parameters.candidateUrl, initialAuthorization.value.initialUrl)
  ) {
    return false;
  }

  const authorization = initialAuthorization.value.authorization;
  const initialOrigins: NavigationOrigins = {
    pendingOrigin: authorization.pendingOrigin,
    trustedOrigin: authorization.trustedOrigin,
  };
  if (!OriginValidator.isAllowedNavigation(parameters.candidateUrl, initialOrigins)) {
    return false;
  }

  initialWebviewAuthorizationsByAccountId.delete(parameters.accountId.value);
  const context: WebviewNavigationContext = {
    accountId: parameters.accountId.value,
    contents: parameters.webviewContents,
    initialOriginToPersist: authorization.initialOriginToPersist,
    accountAccessRevoked: false,
    navigationQueue: createWebviewNavigationQueue(),
    pendingOrigin: authorization.pendingOrigin,
    trustedOrigin: authorization.trustedOrigin,
  };
  webviewNavigationContextsById.set(parameters.webviewContents.id, context);

  function removeDestroyedWebviewContext(): void {
    webviewNavigationContextsById.delete(parameters.webviewContents.id);
  }

  parameters.webviewContents.once('destroyed', removeDestroyedWebviewContext);

  return true;
}

function confirmWebviewOriginChange(origin: string): boolean {
  if (main.isDestroyed()) {
    return false;
  }

  const response = dialog.showMessageBoxSync(main, {
    buttons: [locale.getText('promptCancel'), locale.getText('changeEnvironmentModalConfirm')],
    cancelId: 0,
    defaultId: 0,
    message: locale.getText('changeEnvironmentModalText', {url: origin}),
    title: locale.getText('changeEnvironmentModalTitle'),
    type: 'warning',
  });

  return response === 1;
}

async function handleWebviewNavigationRequest(
  event: Electron.IpcMainInvokeEvent,
  requestValue: unknown,
): Promise<boolean> {
  const request = getWebviewNavigationRequest(requestValue);
  if (event.sender !== main.webContents || event.senderFrame !== event.sender.mainFrame || request.isNothing) {
    return false;
  }

  const navigationRequest = request.unwrapOr(null);
  if (navigationRequest === null) {
    return false;
  }
  const validatedNavigationRequest: WebviewNavigationRequest = navigationRequest;

  const webviewContext = Maybe.of(webviewNavigationContextsById.get(validatedNavigationRequest.webContentsId));
  if (webviewContext.isNothing || webviewContext.value.accountId !== validatedNavigationRequest.accountId) {
    return false;
  }

  const context = webviewContext.value;
  async function navigateWebview(): Promise<boolean> {
    const currentContext = Maybe.of(webviewNavigationContextsById.get(validatedNavigationRequest.webContentsId));
    if (
      currentContext.isNothing ||
      currentContext.value !== context ||
      context.trustedOrigin.isNothing ||
      context.initialOriginToPersist.isJust
    ) {
      return false;
    }

    function authorizeDestinationOrigin(destinationUrl: string, currentTrustedOrigin: string): Maybe<string> {
      return OriginValidator.authorizeOriginChange({
        confirmOriginChange: confirmWebviewOriginChange,
        currentTrustedOrigin: Maybe.just(currentTrustedOrigin),
        destinationUrl,
      });
    }

    function commitAccountTrustedOrigin(origin: string): void {
      const activeContext = Maybe.of(webviewNavigationContextsById.get(validatedNavigationRequest.webContentsId));
      if (activeContext.isJust && activeContext.value === context) {
        persistTrustedOrigin(context.accountId, origin);
        context.trustedOrigin = Maybe.just(origin);
      }
    }

    function getCurrentWebviewUrl(): string {
      return context.contents.getURL();
    }

    async function loadWebviewUrl(destinationUrl: string): Promise<void> {
      await context.contents.loadURL(destinationUrl);
    }

    function setPendingWebviewOrigin(origin: Maybe<string>): void {
      context.pendingOrigin = origin;
    }

    return await navigateWebviewDestination({
      currentTrustedOrigin: context.trustedOrigin.value,
      dependencies: {
        authorizeOriginChange: authorizeDestinationOrigin,
        commitTrustedOrigin: commitAccountTrustedOrigin,
        getCurrentUrl: getCurrentWebviewUrl,
        loadUrl: loadWebviewUrl,
        setPendingOrigin: setPendingWebviewOrigin,
      },
      destinationUrl: validatedNavigationRequest.destinationUrl,
    });
  }

  const navigationSucceeded = await context.navigationQueue(navigateWebview);
  if (!navigationSucceeded) {
    const destinationOrigin = OriginValidator.getHttpOrigin(validatedNavigationRequest.destinationUrl).unwrapOr(
      'invalid',
    );
    logger.warn('Rejected privileged WebView navigation request for origin', destinationOrigin);
  }

  return navigationSucceeded;
}

Object.entries(config).forEach(([key, value]) => {
  if (typeof value === 'undefined' || (typeof value === 'number' && isNaN(value))) {
    logger.warn(`Configuration key "${key}" not defined.`);
  }
});

// Squirrel setup
app.setAppUserModelId(config.appUserModelId);

// Disable mDNS IP masking so local/private IPs are exposed (prevents Windows firewall prompt)
app.commandLine.appendSwitch('disable-features', 'webrtc-hide-local-ips-with-mdns');

// Allow both public and private interfaces for WebRTC
app.commandLine.appendSwitch('force-webrtc-ip-handling-policy', 'default_public_and_private_interfaces');

// IPC events
const bindIpcEvents = (): void => {
  ipcMain.on(EVENT_TYPE.ACTION.SAVE_PICTURE, (_event, bytes: Uint8Array, timestamp: unknown) => {
    const imageTimestamp =
      typeof timestamp === 'string' && timestamp.length > 0 ? Maybe.just(timestamp) : Maybe.nothing<string>();

    return downloadImage(bytes, imageTimestamp);
  });

  ipcMain.on(EVENT_TYPE.ACTION.NOTIFICATION_CLICK, () => WindowManager.showPrimaryWindow());
  ipcMain.on(EVENT_TYPE.WEBAPP.APP_LOADED, event => {
    // Start history in the authenticated app so Back cannot return to the login flow.
    event.sender.navigationHistory.clear();
    WindowManager.flushActionsQueue();
  });

  ipcMain.on(EVENT_TYPE.UI.BADGE_COUNT, (_event, {count, ignoreFlash}: {count?: number; ignoreFlash?: boolean}) => {
    tray.showUnreadCount(main, count, ignoreFlash);
  });

  ipcMain.on(EVENT_TYPE.ACCOUNT.DELETE_DATA, async (event, id: number, accountId: string, partitionId?: string) => {
    if (event.sender !== main?.webContents || event.senderFrame !== event.sender.mainFrame) {
      return;
    }

    initialWebviewAuthorizationsByAccountId.delete(accountId);
    for (const context of webviewNavigationContextsById.values()) {
      if (context.accountId === accountId) {
        context.accountAccessRevoked = true;
        structuredWebappLogger.resetConsoleCapture(context.contents);
      }
    }

    await accountRemovalCoordinator.runAccountRemoval(accountId, async () => {
      await structuredWebappLogger.prepareAccountRemoval(accountId);
      await deleteAccount(id, accountId, partitionId);
      forgetTrustedOriginForAccount(accountId);
    });
    main.webContents.send(EVENT_TYPE.ACCOUNT.DATA_DELETED, accountId);
  });
  ipcMain.on(EVENT_TYPE.WRAPPER.RELOAD, () => forwardWrapperReloadRequest(main.webContents));
  ipcMain.on(EVENT_TYPE.WRAPPER.RELAUNCH, () => lifecycle.relaunch());
  ipcMain.on(EVENT_TYPE.ABOUT.SHOW, () => AboutWindow.showWindow());

  // Answered synchronously: the webview preload reads this via `ipcRenderer.sendSync` while it builds
  // `window.desktopAppConfig`. The config is resolved after app readiness and the handler only returns
  // the cached serializable value.
  ipcMain.on(EVENT_TYPE.DESKTOP.GET_CONFIG, event => {
    event.returnValue = desktopAppConfig;
  });

  ipcMain.handle(EVENT_TYPE.ACTION.GET_OG_DATA, (_event, url) => getOpenGraphDataAsync(url));

  ipcMain.handle(EVENT_TYPE.WRAPPER.NAVIGATE_WEBVIEW_TO_URL, handleWebviewNavigationRequest);
  ipcMain.handle(EVENT_TYPE.DESKTOP.WRITE_APPLICATION_LOGS, structuredWebappLogger.receive);
  ipcMain.handle(EVENT_TYPE.DESKTOP.DOWNLOAD_LOG_ARCHIVE, handleWebViewLogArchiveDownload);

  ipcMain.on(EVENT_TYPE.ACTION.CHANGE_DOWNLOAD_LOCATION, (_event, downloadPath?: string) => {
    if (EnvironmentUtil.platform.IS_WINDOWS) {
      if (downloadPath) {
        fs.ensureDirSync(appHomePath(downloadPath));
      }
      //save the downloadPath locally
      settings.save(SettingsType.DOWNLOAD_PATH, downloadPath);
      settings.persistToFile();
    }
  });
};

const checkConfigV0FullScreen = (mainWindowState: windowStateKeeper.State): void => {
  // if a user still has the old config version 0 and had the window maximized last time
  if (typeof mainWindowState.isMaximized === 'undefined' && isFullScreen === true) {
    main.maximize();
  }
};

const initWindowStateKeeper = (): windowStateKeeper.State => {
  const loadedWindowBounds = settings.restore(SettingsType.WINDOW_BOUNDS, {
    height: WINDOW_SIZE.DEFAULT_HEIGHT,
    width: WINDOW_SIZE.DEFAULT_WIDTH,
  });

  // load version 0 full screen setting
  const showInFullScreen = settings.restore(SettingsType.FULL_SCREEN, 'not-set-in-v0');

  const stateKeeperOptions: windowStateKeeper.Options = {
    defaultHeight: loadedWindowBounds.height,
    defaultWidth: loadedWindowBounds.width,
    path: path.join(app.getPath('userData'), 'config'),
  };

  if (showInFullScreen !== 'not-set-in-v0') {
    stateKeeperOptions.fullScreen = showInFullScreen as boolean;
    stateKeeperOptions.maximize = showInFullScreen as boolean;
    isFullScreen = showInFullScreen as boolean;
  }

  return windowStateKeeper(stateKeeperOptions);
};

function getMainWindowUrl() {
  const baseUrl = EnvironmentUtil.web.getWebappUrl();
  const mainURL = pathToFileURL(INDEX_HTML);
  mainURL.searchParams.set('focus', String(!startHidden));

  if (!baseUrl) {
    // No URL configured in init.json (only applies to Wire Gov builds, which don't fall back to a default).
    mainURL.searchParams.set('noUrlConfigured', 'true');

    return mainURL;
  }

  const webappURL = createWebappUrlWithLoggingCompatibility(baseUrl);
  webappURL.searchParams.set('hl', locale.getCurrent());

  if (customProtocolHandler.hashLocation) {
    webappURL.hash = customProtocolHandler.hashLocation;
  }
  mainURL.searchParams.set('env', encodeURIComponent(webappURL.href));

  return mainURL;
}

// App Windows
const showMainWindow = async (mainWindowState: windowStateKeeper.State): Promise<void> => {
  const showMenuBar = settings.restore(SettingsType.SHOW_MENU_BAR, true);

  const options: BrowserWindowConstructorOptions = {
    autoHideMenuBar: !showMenuBar,
    backgroundColor: '#f7f8fa',
    height: mainWindowState.height,
    icon: iconPath,
    minHeight: WINDOW_SIZE.MIN_HEIGHT,
    minWidth: WINDOW_SIZE.MIN_WIDTH,
    show: false,
    title: config.name,
    webPreferences: {
      backgroundThrottling: false,
      contextIsolation: false,
      nodeIntegration: false,
      preload: PRELOAD_JS,
      sandbox: false,
      webviewTag: true,
    },
    width: mainWindowState.width,
    // eslint-disable-next-line id-length
    x: mainWindowState.x,
    // eslint-disable-next-line id-length
    y: mainWindowState.y,
  };

  ipcMain.handle(EVENT_TYPE.ACTION.GET_DESKTOP_SOURCES, (event, opts) => desktopCapturer.getSources(opts));
  ipcMain.handle(EVENT_TYPE.ACTION.ENCRYPT, (event, plaintext: string) => safeStorage.encryptString(plaintext));
  ipcMain.handle(EVENT_TYPE.ACTION.DECRYPT, (event, encrypted: Uint8Array) =>
    safeStorage.decryptString(Buffer.from(encrypted)),
  );

  main = new BrowserWindow(options);

  remoteMain.enable(main.webContents);

  main.setMenuBarVisibility(showMenuBar);

  mainWindowState.manage(main);
  attachCertificateVerifyProcManagerTo(main);
  checkConfigV0FullScreen(mainWindowState);

  if (typeof argv[config.ARGUMENT.DEVTOOLS] !== 'undefined') {
    openDevTools(argv[config.ARGUMENT.DEVTOOLS]).catch(() =>
      logger.warn(`Could not open DevTools with index "${argv[config.ARGUMENT.DEVTOOLS]}". Does the account exist?`),
    );
  }

  if (!startHidden) {
    if (!WindowUtil.isInView(main)) {
      main.center();
    }

    WindowManager.setPrimaryWindowId(main.id);
    setTimeout(() => main.show(), 800);
  }

  main.webContents.on('will-navigate', event => {
    // Prevent any kind of navigation inside the main window
    event.preventDefault();
  });

  // Handle the new window event in the main Browser Window
  main.webContents.setWindowOpenHandler(details => {
    return {action: 'deny'};
  });

  main.on('focus', () => {
    systemMenu.registerGlobalShortcuts();
    main.flashFrame(false);
  });

  main.on('blur', () => systemMenu.unregisterGlobalShortcuts());

  main.on('page-title-updated', () => tray.showUnreadCount(main));

  main.on('close', event => {
    if (!isQuitting) {
      event.preventDefault();
      logger.log('Closing window...');

      if (main.isFullScreen()) {
        logger.log('Fullscreen detected, leaving full screen before hiding...');
        main.once('leave-full-screen', () => main.hide());
        main.setFullScreen(false);
      } else {
        main.hide();
      }
      systemMenu.unregisterGlobalShortcuts();
    }
  });

  registerRendererDiagnostics({
    app,
    logger,
    reloadMainWindow() {
      main.reload();
    },
    reportReloadFailure(message) {
      showErrorDialog(message);
    },
    wrapperWebContents: main.webContents,
  });

  app.on('child-process-gone', (event, details) => {
    logger.error('child process gone');
    logger.error(event);
    logger.error(details);
  });

  main.webContents.setZoomFactor(1);

  const mainURL = getMainWindowUrl();
  await main.loadURL(mainURL.href);
  const wrapperCSSContent = await fs.readFile(WRAPPER_CSS, 'utf8');
  await main.webContents.insertCSS(wrapperCSSContent);
};

// App Events
const handleAppEvents = (): void => {
  app.on('window-all-closed', async () => {
    if (!EnvironmentUtil.platform.IS_MAC_OS) {
      await lifecycle.quit();
    }
  });

  app.on('activate', () => {
    if (main) {
      main.show();
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
  });

  app.on('login', async (event, webContents, _responseDetails, authInfo, callback) => {
    if (authInfo.isProxy) {
      event.preventDefault();
      const {host, port} = authInfo;

      const systemProxy = await getProxySettings();
      const systemProxySettings = systemProxy && (systemProxy.http || systemProxy.https);
      if (systemProxySettings) {
        const {
          credentials: {username, password},
          protocol,
        } = systemProxySettings;
        proxyInfoArg = ProxyAuth.generateProxyURL({host, port}, {password, protocol, username});
        logger.log('Found system proxy settings, applying settings on the main window...');

        await applyProxySettings(proxyInfoArg, main.webContents);

        return callback(username, password);
      }

      if (proxyInfoArg !== undefined) {
        const authenticatedProxyUrl = proxyInfoArg;
        ipcMain.once(
          EVENT_TYPE.PROXY_PROMPT.SUBMITTED,
          async (_event, promptData: {password: string; username: string}) => {
            logger.log('Proxy info was submitted via prompt');

            const {username, password} = promptData;
            // remove the colon from the protocol to align it with other usages of `generateProxyURL`
            const protocol = authenticatedProxyUrl.protocol.replace(':', '');
            proxyInfoArg = ProxyAuth.generateProxyURL(
              {host, port},
              {
                ...promptData,
                protocol,
              },
            );

            logger.log('Proxy prompt was submitted, applying proxy settings on the main window...');
            await applyProxySettings(proxyInfoArg, main.webContents);
            callback(username, password);
          },
        );

        ipcMain.once(EVENT_TYPE.PROXY_PROMPT.CANCELED, async () => {
          logger.log('Proxy prompt was canceled');

          // TODO: check if we should use `mode: 'auto_detect'` here
          await webContents.session.setProxy({});

          try {
            main.reload();
          } catch (error) {
            showErrorDialog(`Could not reload the window: ${(error as any).message}`);
            logger.error('Could not reload the window:', error);
          }
        });

        await ProxyPromptWindow.showWindow();
      }
    }
  });

  // System Menu, Tray Icon & Show window
  app.on('ready', async () => {
    let regionalLocale: string | undefined;
    try {
      regionalLocale = app.getSystemLocale();
    } catch (error) {
      logger.warn('Failed to read the system regional locale, omitting it from the desktop config:', error);
    }
    desktopAppConfig = createDesktopAppConfig({
      managedConfig: getManagedConfig(),
      regionalLocale,
      version: EnvironmentUtil.app.DESKTOP_VERSION,
    });

    const mainWindowState = initWindowStateKeeper();
    const appMenu = systemMenu.createMenu(isFullScreen, downloadDesktopLogArchive);
    if (EnvironmentUtil.app.IS_DEVELOPMENT) {
      app.commandLine.appendSwitch('enable-webrtc-internals');
      appMenu.append(developerMenu);
    }

    Menu.setApplicationMenu(appMenu);
    tray = new TrayHandler();
    if (!EnvironmentUtil.platform.IS_MAC_OS) {
      tray.initTray();
    }
    await showMainWindow(mainWindowState);

    app.on('ready', async () => {
      const mainWindowState = initWindowStateKeeper();
      const appMenu = systemMenu.createMenu(isFullScreen, downloadDesktopLogArchive);
      if (EnvironmentUtil.app.IS_DEVELOPMENT) {
        appMenu.append(developerMenu);
      }

      Menu.setApplicationMenu(appMenu);
      tray = new TrayHandler();
      if (!EnvironmentUtil.platform.IS_MAC_OS) {
        tray.initTray();
      }
      await showMainWindow(mainWindowState);

      if (EnvironmentUtil.platform.IS_MAC_OS && isInternalBuild()) {
        initMacAutoUpdater(main);
      }
    });
  });
};

const handlePortableFlags = (): void => {
  configuredUserDataPath.match({
    Just: logConfiguredUserDataPath,
    Nothing: handleMissingUserDataPath,
  });
};

function logConfiguredUserDataPath(userDataPath: string): void {
  logger.log(`Saving user data to "${userDataPath}".`);
}

function handleMissingUserDataPath(): void {}

const applyProxySettings = async (authenticatedProxyDetails: URL, webContents: Electron.WebContents): Promise<void> => {
  const proxyURL = authenticatedProxyDetails.origin.split('://')[1];
  const proxyProtocol = authenticatedProxyDetails.protocol;
  const isSocksProxy = proxyProtocol === 'socks4:' || proxyProtocol === 'socks5:';

  logger.info(`Setting proxy on the window to URL "${proxyURL}" with protocol "${proxyProtocol}"...`);
  webContents.session.allowNTLMCredentialsForDomains(authenticatedProxyDetails.hostname);

  const proxyRules = isSocksProxy ? `socks=${proxyURL}` : `http=${proxyURL};https=${proxyURL}`;
  await webContents.session.setProxy({pacScript: '', proxyBypassRules: '', proxyRules});
};

class ElectronWrapperInit {
  logger: logdown.Logger;
  ssoWindow: SingleSignOn | BrowserSingleSignOn | null;

  constructor() {
    this.logger = getLogger('ElectronWrapperInit');
    this.ssoWindow = null;
    ipcMain.on(WebAppEvents.LIFECYCLE.SSO_WINDOW_CLOSE, this.closeSSOWindow);
    ipcMain.on(WebAppEvents.LIFECYCLE.SSO_WINDOW_FOCUS, this.focusSSOWindow);
  }

  run(): void {
    this.logger.log('webviewProtection init');
    this.webviewProtection();
  }

  closeSSOWindow = () => {
    if (this.ssoWindow) {
      this.ssoWindow?.close();
    }
  };

  focusSSOWindow = () => {
    if (this.ssoWindow) {
      this.ssoWindow.focus();
    }
  };

  sendSSOWindowCloseEvent = () => {
    if (this.ssoWindow) {
      main.webContents.send(WebAppEvents.LIFECYCLE.SSO_WINDOW_CLOSED);
    }
  };

  // <webview> hardening
  webviewProtection(): void {
    const openLinkInNewWindowHandler = (
      details: HandlerDetails,
      sender: WebContents,
    ): {action: 'deny'} | {action: 'allow'; overrideBrowserWindowOptions?: BrowserWindowConstructorOptions} => {
      if (SingleSignOn.isSingleSignOnLoginWindow(details.frameName)) {
        if (this.ssoWindow) {
          this.ssoWindow.focus();
          return {action: 'deny'};
        }
        const flow =
          process.platform === 'darwin'
            ? new BrowserSingleSignOn(main, sender, details.url)
            : new SingleSignOn(
                new BrowserWindow(SingleSignOn.getSingleSignOnLoginWindowOptions(main, details.url)),
                sender,
                lifecycle.getAccountId(sender),
                details.url,
              );
        this.ssoWindow = flow;
        flow.onClose = () => {
          this.sendSSOWindowCloseEvent();
          if (this.ssoWindow === flow) {
            this.ssoWindow = null;
          }
        };
        void flow.init().catch(() => {
          this.logger.warn('Unable to initialize SSO window.');
          flow.close();
        });
        return {action: 'deny'};
      }

      if (isPictureInPictureCallWindow(details.frameName)) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: getPictureInPictureCallWindowOptions(),
        };
      }

      this.logger.log('Opening an external window from a webview.');
      mainProcessFireAndForgetInvoker.fireAndForget(() => WindowUtil.openExternal(details.url));

      return {action: 'deny'};
    };

    const enableSpellChecking = settings.restore(SettingsType.ENABLE_SPELL_CHECKING, true);

    app.on('web-contents-created', async (_webviewEvent: ElectronEvent, contents: WebContents) => {
      registerWebAuthnAccountPicker(contents.session);
      remoteMain.enable(contents);
      // disable new Windows by default on everything
      contents.setWindowOpenHandler(() => {
        return {action: 'deny'};
      });
      switch (contents.getType()) {
        case 'window': {
          contents.on('will-attach-webview', (_event, webPreferences, params) => {
            const initialUrl = typeof params.src === 'string' ? params.src : '';
            const accountId = getAccountIdFromWebviewUrl(initialUrl);
            if (accountId.isJust) {
              initialWebviewAuthorizationsByAccountId.delete(accountId.value);
            }

            const initialAuthorization = accountId.andThen(accountIdValue => {
              return OriginValidator.getInitialOriginAuthorization({
                accountId: accountIdValue,
                configuredUrl: getConfiguredWebappUrl(),
                confirmOriginChange: confirmWebviewOriginChange,
                destinationUrl: initialUrl,
                trustedOrigins: getTrustedOrigins(),
              });
            });

            if (accountId.isNothing || initialAuthorization.isNothing) {
              _event.preventDefault();
              const failureReason = accountId.isNothing
                ? 'account-context-unavailable'
                : 'initial-origin-not-authorized';
              this.logger.warn(`event=embedded-webview-attachment-blocked severity=warning reason=${failureReason}`);
              return;
            }

            initialWebviewAuthorizationsByAccountId.set(accountId.value, {
              authorization: initialAuthorization.value,
              initialUrl,
            });

            // Use secure defaults
            params.autosize = 'false';
            params.contextIsolation = 'true';
            params.plugins = 'false';
            webPreferences.allowRunningInsecureContent = false;
            webPreferences.contextIsolation = false;
            webPreferences.experimentalFeatures = false;
            webPreferences.nodeIntegration = false;
            webPreferences.preload = PRELOAD_RENDERER_JS;
            webPreferences.spellcheck = enableSpellChecking;
            webPreferences.webSecurity = true;
            webPreferences.sandbox = false;
          });

          break;
        }
        case 'webview': {
          const initialUrl = contents.getURL();
          const initialAccountId = getAccountIdFromWebviewUrl(initialUrl);
          const wasInitiallyAssociated = associateWebviewWithAccount({
            accountId: initialAccountId,
            candidateUrl: initialUrl,
            webviewContents: contents,
          });
          if (!wasInitiallyAssociated) {
            this.logger.warn('Waiting for the initial URL to associate the privileged WebView with its account.');
          }

          // Electron emits did-start-navigation before will-navigate. Associate the initial
          // destination first so the cancellable navigation handlers can apply account trust.
          contents.on('did-start-navigation', (_event, url, isInPlace, isMainFrame) => {
            if (isInPlace || !isMainFrame) {
              return;
            }
            structuredWebappLogger.resetConsoleCapture(contents);
            const existingContext = Maybe.of(webviewNavigationContextsById.get(contents.id));
            if (existingContext.isJust) {
              return;
            }

            const accountId = getAccountIdFromWebviewUrl(url);
            const wasAssociated = associateWebviewWithAccount({
              accountId,
              candidateUrl: url,
              webviewContents: contents,
            });
            if (!wasAssociated) {
              logger.warn('Could not associate initial WebView navigation with a trusted account origin.');
            }
          });

          // Also invalidate attempts started by the outgoing document during navigation.
          contents.on('did-navigate', () => structuredWebappLogger.resetConsoleCapture(contents));
          contents.once('destroyed', () => structuredWebappLogger.resetConsoleCapture(contents));

          contents.on('did-finish-load', () => {
            const activeContext = Maybe.of(webviewNavigationContextsById.get(contents.id));
            if (activeContext.isNothing || activeContext.value.initialOriginToPersist.isNothing) {
              return;
            }

            const contextForInitialNavigation = activeContext.value;
            function persistLoadedInitialOrigin(origin: string): void {
              const currentContext = Maybe.of(webviewNavigationContextsById.get(contents.id));
              if (currentContext.isNothing || currentContext.value !== contextForInitialNavigation) {
                return;
              }

              persistTrustedOrigin(currentContext.value.accountId, origin);
              currentContext.value.trustedOrigin = Maybe.just(origin);
              currentContext.value.pendingOrigin = Maybe.nothing<string>();
              currentContext.value.initialOriginToPersist = Maybe.nothing<string>();
            }

            commitInitialOriginAfterSuccessfulLoad({
              commitTrustedOrigin: persistLoadedInitialOrigin,
              currentUrl: contents.getURL(),
              destinationOrigin: contextForInitialNavigation.initialOriginToPersist,
              didLoadSuccessfully: true,
            });
          });

          registerNavigationEventHandlers({
            getNavigationOrigins: () => {
              return getNavigationOrigins(contents.id);
            },
            logNavigationDecision,
            onWillNavigate: listener => {
              contents.on('will-navigate', listener);
            },
            onWillRedirect: listener => {
              contents.on('will-redirect', listener);
            },
          });

          // Open webview links outside of the app
          contents.setWindowOpenHandler(details => openLinkInNewWindowHandler(details, contents));

          if (proxyInfoArg !== undefined) {
            this.logger.log('Found proxy settings in arguments, applying settings on the webview...');
            await applyProxySettings(proxyInfoArg, contents);
          }

          const writeWebViewConsoleMessage = createWebViewConsoleLogger({
            getAccountId() {
              return structuredWebappLogger.getConsoleLogAccountId(contents);
            },
            getLogFilePath(accountId) {
              return getWebViewLogPath({
                accountId,
                date: new Date(),
                logDirectory: getLogDirectory(),
              });
            },
            reportWriteFailure() {
              logger.error('Could not write an account WebView console message to its account log.');
            },
            writeLogMessage: writeBoundedConsoleLogMessage,
          });

          contents.on('console-message', messageDetails => {
            const source = {sender: contents, senderFrame: messageDetails.frame};
            if (structuredWebappLogger.shouldCaptureConsoleMessage(source, messageDetails.message)) {
              void writeWebViewConsoleMessage(messageDetails);
            }
          });

          if (enableSpellChecking) {
            try {
              const currentLocale = locale.getCurrent();
              const availableSpellCheckerLanguages = contents.session.availableSpellCheckerLanguages;
              const foundLanguages = locale.supportedSpellCheckLanguages[currentLocale].filter(language =>
                availableSpellCheckerLanguages.includes(language),
              );
              contents.session.setSpellCheckerLanguages(foundLanguages);
            } catch (error) {
              logger.error(error);
              contents.session.setSpellCheckerLanguages([]);
            }
          }

          // Disable TLS < v1.2
          contents.session.setSSLConfig({minVersion: 'tls1.2'});

          contents.session.setCertificateVerifyProc(setCertificateVerifyProc);

          // Windows handles Alt natively; toggling here as well immediately hides the menu again.
          if (!EnvironmentUtil.platform.IS_WINDOWS) {
            contents.on('before-input-event', (_event, input) => {
              if (input.type === 'keyUp' && input.key === 'Alt') {
                const mainBrowserWindow = WindowManager.getPrimaryWindow();

                if (mainBrowserWindow) {
                  const isAutoHide = mainBrowserWindow.isMenuBarAutoHide();
                  const isVisible = mainBrowserWindow.isMenuBarVisible();
                  if (isAutoHide) {
                    mainBrowserWindow.setMenuBarVisibility(!isVisible);
                  }
                }
              }
            });
          }

          break;
        }
      }
    });
  }
}

customProtocolHandler.registerCoreProtocol();
handlePortableFlags();
lifecycle
  .checkSingleInstance()
  .then(() => lifecycle.initSquirrelListener())
  .catch(error => logger.error(error));

// Reloads the entire view when a `relaunch` is triggered (MacOS only, as other platform will quit and restart the app)
lifecycle.addRelaunchListeners(async () => {
  const mainURL = getMainWindowUrl();
  await main.loadURL(mainURL.href);
});

// Stop further execution on update to prevent second tray icon
if (lifecycle.isFirstInstance) {
  initializeFirstInstance({
    bindIpcEvents,
    handleAppEvents,
    initializeElectronWrapper() {
      try {
        new ElectronWrapperInit().run();
      } catch (error) {
        logger.error(error);
      }
    },
    startDesktopLogLifecycle() {
      mainProcessFireAndForgetInvoker.fireAndForget(async () => {
        await initializeDesktopLogLifecycle({
          reportCleanupFailure(error: unknown) {
            logger.error('Failed to complete initial desktop log cleanup.', error);
          },
          runInitialCleanup: runDesktopLogCleanup,
          schedulePeriodicCleanup() {
            scheduleLogCleanup({
              fireAndForget: mainProcessFireAndForgetInvoker.fireAndForget,
              intervalMilliseconds: LOG_CLEANUP_INTERVAL_MILLISECONDS,
              runCleanup: runDesktopLogCleanup,
              setInterval(callback: () => void, intervalMilliseconds: number): NodeJS.Timeout {
                return setInterval(callback, intervalMilliseconds);
              },
            });
          },
        });
      });
    },
  });
}

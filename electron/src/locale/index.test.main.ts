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

import {app} from 'electron';
import {replace, restore} from 'sinon';

import * as assert from 'assert';

import {settings} from '../settings/ConfigurationPersistence';
import {SettingsType} from '../settings/SettingsType';

import {getCurrent, getText, LANGUAGES, setLocale} from './index';

describe('locale', () => {
  let savedSettings: Record<string, unknown>;
  let systemLocale: string;

  beforeEach(() => {
    savedSettings = {};
    systemLocale = 'en-US';

    replace(app, 'getLocale', () => systemLocale);
    replace(
      settings,
      'restore',
      <T>(name: string, defaultValue?: T): T =>
        name in savedSettings ? (savedSettings[name] as T) : (defaultValue as T),
    );
    replace(settings, 'save', (name: string, value: unknown) => {
      savedSettings[name] = value;
      return true as const;
    });
    replace(settings, 'delete', (name: string) => {
      delete savedSettings[name];
      return true as const;
    });
  });

  afterEach(() => restore());

  describe('getCurrent', () => {
    it('uses the system language when no language is saved', () => {
      systemLocale = 'de-DE';

      assert.strictEqual(getCurrent(), 'de');
    });

    it('follows changes of the system language when no language is saved', () => {
      assert.strictEqual(getCurrent(), 'en');

      systemLocale = 'de-DE';

      assert.strictEqual(getCurrent(), 'de');
    });

    it('falls back to English for an unsupported system language', () => {
      systemLocale = 'xx-XX';

      assert.strictEqual(getCurrent(), 'en');
    });

    it('uses the saved language regardless of the system language', () => {
      savedSettings[SettingsType.LOCALE] = 'fr';
      systemLocale = 'de-DE';

      assert.strictEqual(getCurrent(), 'fr');
    });
  });

  describe('setLocale', () => {
    it('saves a language that differs from the system language', () => {
      systemLocale = 'de-DE';

      setLocale('en');

      assert.strictEqual(savedSettings[SettingsType.LOCALE], 'en');
      assert.strictEqual(getCurrent(), 'en');
    });

    it('does not save the system language', () => {
      systemLocale = 'de-DE';

      setLocale('de');

      assert.strictEqual(SettingsType.LOCALE in savedSettings, false);
      assert.strictEqual(getCurrent(), 'de');
    });

    it('removes a saved language when the system language is chosen', () => {
      savedSettings[SettingsType.LOCALE] = 'en';
      systemLocale = 'de-DE';

      setLocale('de');

      assert.strictEqual(SettingsType.LOCALE in savedSettings, false);
      assert.strictEqual(getCurrent(), 'de');
    });
  });

  describe('getText', () => {
    it('translates into the language at the time of the call', () => {
      assert.strictEqual(getText('menuConversation'), LANGUAGES.en.menuConversation);

      systemLocale = 'de-DE';

      assert.strictEqual(getText('menuConversation'), LANGUAGES.de.menuConversation);
    });
  });
});

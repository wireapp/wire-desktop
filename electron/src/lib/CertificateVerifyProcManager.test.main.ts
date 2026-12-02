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

import {app, dialog, Request as CertificateVerifyRequest} from 'electron';
import {fake, replace, restore, useFakeTimers} from 'sinon';

import * as assert from 'assert';

import {setCertificateVerifyProc} from './CertificateVerifyProcManager';

import de from '../locale/de-DE.json';
import {settings} from '../settings/ConfigurationPersistence';

const CERT_AUTHORITY_INVALID = -202;

describe('CertificateVerifyProcManager', () => {
  afterEach(() => restore());

  it('translates the certificate warning into the language at the time it is shown', async () => {
    useFakeTimers({toFake: ['setTimeout']});
    replace(app, 'getLocale', () => 'de-DE');
    replace(settings, 'restore', <T>(_name: string, defaultValue?: T): T => defaultValue as T);
    const showMessageBox = fake.resolves({response: 0, checkboxChecked: false});
    replace(dialog, 'showMessageBox', showMessageBox as any);

    await setCertificateVerifyProc(
      {
        hostname: 'example.com',
        validatedCertificate: {},
        verificationResult: 'net::ERR_CERT_AUTHORITY_INVALID',
        errorCode: CERT_AUTHORITY_INVALID,
      } as CertificateVerifyRequest,
      fake(),
    );

    const dialogOptions = showMessageBox.firstCall.args[1];
    assert.deepStrictEqual(dialogOptions.buttons, [
      de.certificateVerifyProcManagerRetry,
      de.certificateVerifyProcManagerShowDetails,
    ]);
    assert.strictEqual(dialogOptions.message, de.certificateVerifyProcManagerWarningTitle);
  });
});

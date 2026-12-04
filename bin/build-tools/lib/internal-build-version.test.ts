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

import assert from 'node:assert';

import {calculateInternalBuildVersion, type InternalBuildVersion} from './internal-build-version';

describe('Internal build version', () => {
  it('combines the configured offset and workflow run number', () => {
    const actualInternalBuildVersion = calculateInternalBuildVersion({
      baseVersion: '3.47.0',
      buildNumberOffset: '5000',
      workflowRunNumber: '5',
    });
    const expectedInternalBuildVersion = {
      buildNumber: 5005,
      numericVersion: '3.47.5005',
      packagedVersion: '3.47.5005-internal',
    };

    assert.deepStrictEqual(actualInternalBuildVersion, expectedInternalBuildVersion);
  });

  it('preserves a nonzero patch component from the packaged version', () => {
    const actualInternalBuildVersion = calculateInternalBuildVersion({
      baseVersion: '3.47.1',
      buildNumberOffset: '5000',
      workflowRunNumber: '5',
    });
    const expectedInternalBuildVersion = {
      buildNumber: 5005,
      numericVersion: '3.47.1.5005',
      packagedVersion: '3.47.1.5005-internal',
    };

    assert.deepStrictEqual(actualInternalBuildVersion, expectedInternalBuildVersion);
  });

  it('accepts the largest Windows MSI version components', () => {
    const actualInternalBuildVersion = calculateInternalBuildVersion({
      baseVersion: '255.255.0',
      buildNumberOffset: '65534',
      requireWindowsMsiVersion: true,
      workflowRunNumber: '1',
    });
    const expectedInternalBuildVersion = {
      buildNumber: 65535,
      numericVersion: '255.255.65535',
      packagedVersion: '255.255.65535-internal',
    };

    assert.deepStrictEqual(actualInternalBuildVersion, expectedInternalBuildVersion);
  });

  type InvalidWindowsMsiBaseVersionCase = {
    baseVersion: string;
    expectedErrorMessage: RegExp;
  };

  function createInvalidWindowsMsiBaseVersionTest(
    invalidBaseVersionCase: InvalidWindowsMsiBaseVersionCase,
  ): () => void {
    const {baseVersion, expectedErrorMessage} = invalidBaseVersionCase;

    return () => {
      const invalidWindowsMsiBaseVersionOptions = {
        baseVersion,
        buildNumberOffset: '5000',
        requireWindowsMsiVersion: true,
        workflowRunNumber: '5',
      };
      const calculateWithInvalidWindowsMsiBaseVersion = (): InternalBuildVersion => {
        return calculateInternalBuildVersion(invalidWindowsMsiBaseVersionOptions);
      };

      assert.throws(calculateWithInvalidWindowsMsiBaseVersion, expectedErrorMessage);
    };
  }

  const windowsMsiComponentLimitMessage = /Windows MSI major and minor versions must not exceed 255/;

  it(
    'rejects 256.1.0 as a Windows MSI base version',
    createInvalidWindowsMsiBaseVersionTest({
      baseVersion: '256.1.0',
      expectedErrorMessage: windowsMsiComponentLimitMessage,
    }),
  );

  it(
    'rejects 1.256.0 as a Windows MSI base version',
    createInvalidWindowsMsiBaseVersionTest({
      baseVersion: '1.256.0',
      expectedErrorMessage: windowsMsiComponentLimitMessage,
    }),
  );

  it(
    'rejects 3.47.1 as a Windows MSI base version',
    createInvalidWindowsMsiBaseVersionTest({
      baseVersion: '3.47.1',
      expectedErrorMessage: /Windows MSI builds require an electron\/wire\.json version in major\.minor\.0 format/,
    }),
  );

  it('rejects a Windows MSI build number greater than 65535', () => {
    const excessiveWindowsMsiBuildNumberOptions = {
      baseVersion: '3.47.0',
      buildNumberOffset: '65535',
      requireWindowsMsiVersion: true,
      workflowRunNumber: '1',
    };
    const calculateWithExcessiveWindowsMsiBuildNumber = (): InternalBuildVersion => {
      return calculateInternalBuildVersion(excessiveWindowsMsiBuildNumberOptions);
    };

    assert.throws(calculateWithExcessiveWindowsMsiBuildNumber, /Windows MSI build numbers must not exceed 65535/);
  });

  it('rejects a missing or invalid build number offset', () => {
    const missingBuildNumberOffsetOptions = {
      baseVersion: '3.47.0',
      buildNumberOffset: '',
      workflowRunNumber: '5',
    };
    const calculateWithMissingBuildNumberOffset = (): InternalBuildVersion => {
      return calculateInternalBuildVersion(missingBuildNumberOffsetOptions);
    };

    assert.throws(calculateWithMissingBuildNumberOffset, /Build number offset must be a non-negative integer/);
  });

  it('rejects malformed base versions', () => {
    const malformedBaseVersionOptions = {
      baseVersion: '3.47',
      buildNumberOffset: '5000',
      workflowRunNumber: '5',
    };
    const calculateWithMalformedBaseVersion = (): InternalBuildVersion => {
      return calculateInternalBuildVersion(malformedBaseVersionOptions);
    };

    assert.throws(calculateWithMalformedBaseVersion, /numeric major\.minor\.patch base version/);
  });

  it('rejects build number arithmetic outside the safe integer range', () => {
    const excessiveBuildNumberOptions = {
      baseVersion: '3.47.0',
      buildNumberOffset: '9007199254740991',
      workflowRunNumber: '5',
    };
    const calculateWithExcessiveBuildNumber = (): InternalBuildVersion => {
      return calculateInternalBuildVersion(excessiveBuildNumberOptions);
    };

    assert.throws(calculateWithExcessiveBuildNumber, /supported range/);
  });
});

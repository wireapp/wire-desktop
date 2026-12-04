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

import {selectWindowsInternalArtifactFileNames} from './windows-internal-artifacts';

describe('Windows Internal artifacts', () => {
  it('selects the complete Squirrel and MSI installer set for the expected version', () => {
    const availableArtifactFileNames = [
      'WireInternal-Setup.exe',
      'WireInternal-3.47.3281-full.nupkg',
      'RELEASES',
      'WireInternal-3.47.3281-x64.msi',
      'WireInternal-Setup.msi',
      'unrelated-file.txt',
    ];
    const actualArtifactFileNames = selectWindowsInternalArtifactFileNames({
      availableArtifactFileNames,
      expectedVersion: '3.47.3281',
    });
    const expectedArtifactFileNames = [
      'WireInternal-Setup.exe',
      'WireInternal-3.47.3281-full.nupkg',
      'RELEASES',
      'WireInternal-3.47.3281-x64.msi',
      'WireInternal-Setup.msi',
    ];

    assert.deepStrictEqual(actualArtifactFileNames, expectedArtifactFileNames);
  });

  it('accepts and returns artifact filenames with the casing emitted by Windows packaging', () => {
    const availableArtifactFileNames = [
      'WireInternal-Setup.exe',
      'wireinternal-3.47.3281-full.nupkg',
      'RELEASES',
      'WireInternal-3.47.3281-x64.msi',
      'WireInternal-Setup.msi',
    ];
    const actualArtifactFileNames = selectWindowsInternalArtifactFileNames({
      availableArtifactFileNames,
      expectedVersion: '3.47.3281',
    });

    assert.strictEqual(actualArtifactFileNames[1], 'wireinternal-3.47.3281-full.nupkg');
  });

  it('rejects an incomplete installer set and reports each missing file', () => {
    const availableArtifactFileNames = ['WireInternal-Setup.exe', 'RELEASES'];
    const incompleteInstallerSetOptions = {availableArtifactFileNames, expectedVersion: '3.47.3281'};
    const selectIncompleteInstallerSet = (): string[] => {
      return selectWindowsInternalArtifactFileNames(incompleteInstallerSetOptions);
    };
    const expectedMissingFilesMessage =
      /WireInternal-3\.47\.3281-full\.nupkg.*WireInternal-3\.47\.3281-x64\.msi.*WireInternal-Setup\.msi/;

    assert.throws(selectIncompleteInstallerSet, expectedMissingFilesMessage);
  });

  it('rejects a version that cannot be used to select the matching MSI and Squirrel package', () => {
    const internalAppVersionOptions = {availableArtifactFileNames: [], expectedVersion: '3.47.3281-internal'};
    const selectWithInternalAppVersion = (): string[] => {
      return selectWindowsInternalArtifactFileNames(internalAppVersionOptions);
    };

    assert.throws(selectWithInternalAppVersion, /Expected a numeric major\.minor\.build version/);
  });
});

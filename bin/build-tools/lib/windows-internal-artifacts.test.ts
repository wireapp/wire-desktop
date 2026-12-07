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

import {
  selectWindowsInternalInstallerFileNames,
  type WindowsInternalInstallerFileNames,
} from './windows-internal-artifacts';

describe('Windows Internal installer files', () => {
  it('selects only the EXE and generic MSI for publication after validating all build artifacts', () => {
    const availableArtifactFileNames = [
      'WireInternal-Setup.exe',
      'WireInternal-3.47.3281-full.nupkg',
      'RELEASES',
      'WireInternal-3.47.3281-x64.msi',
      'WireInternal-Setup.msi',
      'unrelated-file.txt',
    ];
    const actualInstallerFileNames = selectWindowsInternalInstallerFileNames({
      availableArtifactFileNames,
      expectedVersion: '3.47.3281',
    });
    const expectedInstallerFileNames = {
      setupExecutableFileName: 'WireInternal-Setup.exe',
      setupMsiFileName: 'WireInternal-Setup.msi',
    };

    assert.deepStrictEqual(actualInstallerFileNames, expectedInstallerFileNames);
  });

  it('preserves the emitted casing for the two published installers', () => {
    const availableArtifactFileNames = [
      'wireinternal-setup.EXE',
      'wireinternal-3.47.3281-full.nupkg',
      'RELEASES',
      'WireInternal-3.47.3281-x64.msi',
      'wireinternal-setup.MSI',
    ];
    const actualInstallerFileNames = selectWindowsInternalInstallerFileNames({
      availableArtifactFileNames,
      expectedVersion: '3.47.3281',
    });
    const expectedInstallerFileNames = {
      setupExecutableFileName: 'wireinternal-setup.EXE',
      setupMsiFileName: 'wireinternal-setup.MSI',
    };

    assert.deepStrictEqual(actualInstallerFileNames, expectedInstallerFileNames);
  });

  it('rejects a missing support artifact even when both published installers exist', () => {
    const availableArtifactFileNames = ['WireInternal-Setup.exe', 'WireInternal-Setup.msi', 'RELEASES'];
    const incompleteInstallerSetOptions = {availableArtifactFileNames, expectedVersion: '3.47.3281'};
    const selectIncompleteInstallerSet = (): WindowsInternalInstallerFileNames => {
      return selectWindowsInternalInstallerFileNames(incompleteInstallerSetOptions);
    };
    const expectedMissingFilesMessage = /WireInternal-3\.47\.3281-full\.nupkg.*WireInternal-3\.47\.3281-x64\.msi/;

    assert.throws(selectIncompleteInstallerSet, expectedMissingFilesMessage);
  });

  it('rejects an incomplete installer set and reports missing published files', () => {
    const availableArtifactFileNames = ['WireInternal-Setup.exe', 'RELEASES'];
    const incompleteInstallerSetOptions = {availableArtifactFileNames, expectedVersion: '3.47.3281'};
    const selectIncompleteInstallerSet = (): WindowsInternalInstallerFileNames => {
      return selectWindowsInternalInstallerFileNames(incompleteInstallerSetOptions);
    };

    assert.throws(selectIncompleteInstallerSet, /WireInternal-Setup\.msi/);
  });

  it('rejects a version that cannot be used to select the matching MSI and Squirrel package', () => {
    const internalAppVersionOptions = {availableArtifactFileNames: [], expectedVersion: '3.47.3281-internal'};
    const selectWithInternalAppVersion = (): WindowsInternalInstallerFileNames => {
      return selectWindowsInternalInstallerFileNames(internalAppVersionOptions);
    };

    assert.throws(selectWithInternalAppVersion, /Expected a numeric major\.minor\.build version/);
  });
});

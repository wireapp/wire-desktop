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

import fs from 'node:fs';
import path from 'node:path';

import assert from 'node:assert';

const repositoryRoot = path.resolve(process.cwd());
const packageJson = JSON.parse(fs.readFileSync(path.join(repositoryRoot, 'package.json'), 'utf8'));
const windowsPipeline = fs.readFileSync(path.join(repositoryRoot, 'jenkins/windows.groovy'), 'utf8');

describe('Jenkins Squirrel packaging', () => {
  it('builds a clean MSI before Squirrel mutates the application directory', () => {
    assert.strictEqual(
      packageJson.scripts['build:win:installers'],
      'rimraf wrap/dist && npm run build:win:msi:package -- -m && npm run build:win:installer:package',
    );
    assert.strictEqual(
      packageJson.scripts['build:win:installers:manual'],
      'rimraf wrap/dist && npm run build:win:msi:package -- -m && npm run build:win:installer:package -- -m',
    );
    assert.strictEqual(
      packageJson.scripts['build:win:installer'],
      'rimraf wrap/dist && npm run build:win:installer:package --',
    );
    assert.strictEqual(
      packageJson.scripts['build:win:msi'],
      'rimraf wrap/dist && npm run build:win:msi:package --',
    );
    const signApplicationStage = windowsPipeline.indexOf("stage('Sign application')");
    const buildInstallersStage = windowsPipeline.indexOf("stage('Build installers')");
    assert.ok(signApplicationStage >= 0 && signApplicationStage < buildInstallersStage);
    assert.match(
      windowsPipeline,
      /if \(production \|\| custom\) \{\s+bat 'npm run build:win:installers'\s+\} else \{\s+bat 'npm run build:win:installers:manual'/,
    );
  });

  it('signs and verifies production Windows artifacts while excluding the Squirrel staging copy', () => {
    assert.doesNotMatch(windowsPipeline, /--failfast/);
    assert.doesNotMatch(windowsPipeline, /--exit-non-zero-on-fail/);

    const signApplicationStageStart = windowsPipeline.indexOf("stage('Sign application')");
    const buildInstallersStageStart = windowsPipeline.indexOf("stage('Build installers')");
    const signInstallerStageStart = windowsPipeline.indexOf("stage('Sign installer')");
    const verifyStageStart = windowsPipeline.indexOf("stage('verify')");
    const signApplicationStage = windowsPipeline
      .slice(signApplicationStageStart, buildInstallersStageStart)
      .replace(/\s+/g, ' ');
    const signInstallerStage = windowsPipeline.slice(signInstallerStageStart, verifyStageStart).replace(/\s+/g, ' ');
    const finalVerificationStage = windowsPipeline.slice(verifyStageStart).replace(/\s+/g, ' ');

    assert.match(
      signApplicationStage,
      /for \/r "wrap\\\\build" %%f in \(\*\.exe\) do \(smctl sign .*?--digalg SHA256 --timestamp -v \|\| exit \/b 1 & signtool\.exe verify \/v \/pa \/all \/tw "%%~ff" \|\| exit \/b 1\)/,
    );

    assert.match(
      signInstallerStage,
      /for %%f in \("wrap\\\\dist\\\\\*-Setup\.exe"\) do \(smctl sign .*?--digalg SHA256 --timestamp -v \|\| exit \/b 1 & signtool\.exe verify \/v \/pa \/all \/tw "%%~ff" \|\| exit \/b 1\)/,
    );
    assert.match(
      signInstallerStage,
      /for %%f in \("wrap\\\\dist\\\\\*\.msi"\) do \(smctl sign .*?--digalg SHA256 --timestamp -v \|\| exit \/b 1 & signtool\.exe verify \/v \/pa \/all \/tw "%%~ff" \|\| exit \/b 1\)/,
    );

    assert.match(finalVerificationStage, /stage\('verify'\)/);
    assert.match(
      finalVerificationStage,
      /for \/r "wrap\\\\build" %%f in \(\*\.exe\) do \(if \/i not "%%~nxf"=="Squirrel\.exe" \(signtool\.exe verify \/v \/pa \/all \/tw "%%~ff" \|\| exit \/b 1\)\)/i,
    );
    assert.match(finalVerificationStage, /wrap\\\\dist\\\\\*-Setup\.exe/);
    assert.match(finalVerificationStage, /wrap\\\\dist\\\\\*\.msi/);
    assert.match(finalVerificationStage, /signtool\.exe verify \/v \/pa \/all \/tw/);
  });
});

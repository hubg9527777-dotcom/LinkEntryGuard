'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const workflow=fs.readFileSync(path.join(root,'.github/workflows/release.yml'),'utf8');
const script=workflow.split('- name: Publish GitHub Release')[1].split('run: |\n')[1].split('\n').map(line=>line.replace(/^ {10}/,'')).join('\n');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'leg-release-test-'));
const sha='a'.repeat(40), other='b'.repeat(40), tag='c'.repeat(40);
try {
  fs.writeFileSync(path.join(dir,'git'),'#!/bin/bash\nprintf "%s\\n" "$MOCK_HEAD"\n',{mode:0o700});
  fs.writeFileSync(path.join(dir,'gh'),`#!/bin/bash
set -eu
if [[ "$1" == release ]]; then echo PUBLISHED; exit 0; fi
if [[ "$MOCK_MODE" == missing ]]; then exit 1; fi
if [[ "$2" == */git/ref/tags/* ]]; then
 case "$MOCK_MODE" in
 annotated) echo '{"object":{"type":"tag","sha":"${tag}"}}';;
 moved) echo '{"object":{"type":"commit","sha":"${other}"}}';;
 *) echo '{"object":{"type":"commit","sha":"${sha}"}}';;
 esac
else
 echo '{"object":{"type":"commit","sha":"${sha}"}}'
fi
`,{mode:0o700});
  for(const [mode,version,ok] of [['normal','v1.0.3',true],['annotated','v1.0.3',true],['moved','v1.0.3',false],['missing','v1.0.3',false],['normal','v1.0.2',false]]) {
    const result=spawnSync('bash',['-c',script],{cwd:root,encoding:'utf8',env:{...process.env,PATH:dir+':'+process.env.PATH,MOCK_HEAD:sha,MOCK_MODE:mode,GITHUB_REF_NAME:version,GITHUB_REPOSITORY:'test/repo'}});
    assert.equal(result.status===0,ok,`${mode} ${version}: ${result.stderr}`);assert.equal(result.stdout.includes('PUBLISHED'),ok);
  }
  console.log('PASS: release tag check accepts matching lightweight/annotated tags, rejects moved/missing tags and wrong version (mocked CLI).');
} finally {fs.rmSync(dir,{recursive:true,force:true});}

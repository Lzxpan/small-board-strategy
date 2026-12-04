'use strict';
// For the red-phase command only: expose an old private evaluator without changing
// any calculation or rewriting the immutable historical source file.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../../test/fixtures/v0.1.8/rules.cjs'),'utf8');
const context={module:{exports:{}}};
vm.runInNewContext(source.replace('CONFIG, PROFILES, AI_STYLES, SIDES, other,','skillValue, CONFIG, PROFILES, AI_STYLES, SIDES, other,'),context);
module.exports=context.module.exports;

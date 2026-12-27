#!/usr/bin/env bun
import { check } from './check';
import { format } from './report';

const problems = check(process.cwd(), process.argv.slice(2));
for (const problem of problems) console.error(format(problem));
if (problems.length > 0) process.exitCode = 1;

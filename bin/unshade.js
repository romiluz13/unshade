#!/usr/bin/env node
import { command } from '../src/command.js';

process.exitCode = await command(process.argv.slice(2));

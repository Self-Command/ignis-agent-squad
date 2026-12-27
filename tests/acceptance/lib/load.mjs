import { readText, readJson, PRD_PATH, CONTRACT_PATH } from './repo.mjs';
import { parsePrd } from './prd.mjs';
import { parseContract } from './contract.mjs';
import { buildMatrix } from './matrix.mjs';

export function loadProjectSpecs() {
  const prdText = readText(PRD_PATH);
  const contractText = readText(CONTRACT_PATH);
  const prd = parsePrd(prdText);
  const contract = parseContract(contractText);
  const extraAcs = readJson('tests/acceptance/data/extra-acs.json');
  const extraTests = readJson('tests/acceptance/data/extra-tests.json');
  const staticChecks = readJson('tests/acceptance/data/static-checks.json');
  const matrix = buildMatrix({ prd, contract, extraAcs, extraTests, staticChecks });
  return { prdText, contractText, prd, contract, extraAcs, extraTests, staticChecks, matrix };
}

// An access key ID written as AWS issues one, for the credentials rule to find: no AWS account has it.
// (AWS's documented example key, AKIA…EXAMPLE, says it is none and is not reported.) Test fixtures are kept out of
// GitHub's secret scanning by .github/secret_scanning.yml.
export const awsKey = 'AKIAZ7TQ4M2XPLR9W3HC';
import { pad } from 'left-pad-alias';
export const padded = pad;

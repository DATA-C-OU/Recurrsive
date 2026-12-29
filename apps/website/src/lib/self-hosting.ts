/**
 * The commands that host the product on one machine, as docs/DEPLOYMENT.md has
 * them: CI runs those (scripts/self-host.mjs), and a test holds these to them.
 */

import { PRODUCT } from '@/lib/product';
export const SELF_HOST = `git clone ${PRODUCT.source}.git && cd ${PRODUCT.name}
# Every setting, and four secrets of your own. Made once: what is stored cannot be read with others
test -f .env || (umask 077; {
  cat .env.example
  for name in POSTGRES_PASSWORD JWT_SECRET SECRETS_ENCRYPTION_KEY SETUP_TOKEN; do echo "$name=$(openssl rand -hex 32)"; done
} > .env)
docker compose up --build -d --wait
grep ^SETUP_TOKEN= .env    # open http://localhost:3100 and make the first admin with it`;

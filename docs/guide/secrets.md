# Secrets

A secret is a value an app needs and nobody should read back: a database password, an API token, a signing key. Provelox keeps each one as a Docker secret. It is mounted in the container as a file under `/run/secrets/<name>`, and it can be replaced or deleted, but it is never shown again, not even to an admin.

There are two ways to give an app a secret.

## Secrets set on an app

Open the app's **Configuration → Secrets** tab. Enter a name (letters, numbers, dots, dashes and underscores) and a value, then **Save and restart**. The app restarts with the file at `/run/secrets/<name>`.

- **Replace value** writes a new value. The old one is removed once the app has switched to the new one.
- **Delete** removes the secret. The app restarts without it.

Many images read a password from a file through a variable ending in `_FILE`. Set, for example, `POSTGRES_PASSWORD_FILE=/run/secrets/db-password` under **Environment**.

## Secrets from a compose file

A compose project can declare its secrets. The value comes from a project variable, so the compose file never contains it:

```yaml
services:
  web:
    image: registry.example.com/web:1.4
    secrets: [db_pass]
    environment:
      DB_PASSWORD_FILE: /run/secrets/db_pass
secrets:
  db_pass: { environment: DB_PASSWORD }
```

The form asks for `DB_PASSWORD` as a secret field (hidden, with a button to show it).

- **Deploying** with a value creates the Docker secret and mounts it in `web`.
- **Updating** the project with the field left blank keeps the secret `web` already has. Type a value to change it. The review says which services change.
- **Removing** the secret from the file removes it from the service on the next update. Its Docker secret is deleted once the service has switched.

The project's page has a **Secrets** section that lists every secret of the project's services, by service, with the variable each one came from. **Delete** there removes a secret and restarts its service without it. If the compose file still names the secret, the next update asks for its value again.

Provelox never keeps a secret's value, so a blank field on an update only works when the service already has the secret. If you have lost the value, type the new one.

Compose secrets can only take their value from a variable. A `file:` secret (a file on the server) and an `external:` secret (one made outside Provelox) are refused, like host paths in volumes. See [Compose file](/reference/compose-file) for the full rules.

## Limits

- A secret is at most 500 KB.
- An app can have at most 50 secrets.
- Names are plain file names: no slashes, and at most 64 characters.

## Things to know

- A secret set on an app's Secrets tab cannot yet be moved into a compose project with **Move into a project…**. Apps with compose secrets are not affected. Move the app first, or declare the secret in the project's file.
- If Docker loses its secrets (a Swarm that was rebuilt, or after `uninstall --delete-data`), the app cannot start until each secret is set again. The Secrets tab and the project's Secrets section say which ones are missing.
- Activity records a secret set, replaced or deleted on an app's Secrets tab, by name only. A project deploy is recorded as a deploy; the values are never recorded.

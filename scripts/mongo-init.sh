#!/bin/sh
set -eu

: "${MONGO_ROOT_PASSWORD:?Set MONGO_ROOT_PASSWORD}"
: "${MONGO_APP_PASSWORD:?Set MONGO_APP_PASSWORD}"

for value in "$MONGO_ROOT_PASSWORD" "$MONGO_APP_PASSWORD"; do
    if [ "${#value}" -lt 32 ] || ! printf '%s' "$value" | grep -Eq '^[A-Za-z0-9_-]+$'; then
        echo "MongoDB passwords must be at least 32 URL-safe characters." >&2
        exit 1
    fi
done

mongosh --quiet --eval "db.getSiblingDB('messplanner').createUser({user: 'messmate_app', pwd: '$MONGO_APP_PASSWORD', roles: [{role: 'readWrite', db: 'messplanner'}]})"

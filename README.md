# Hamtdaa

A Mongolian-language carpool MVP built with Next.js, React, TypeScript and Firebase. Private development repository; not a public open-source release or a production transport service.

[Монгол заавар](README.mn.md)

## Features
Passenger/driver discovery, route matching, phone and guest authentication, ride requests, seat reservations, pickup PINs, realtime chat and driver/admin workflows. Maps, Places and Routes integrations require your own restricted credentials.

## Architecture
- app/: Next.js pages and API entry point.
- frontend/: React screens, map, discovery, rides and profile UI.
- backend/: Admin SDK services, authorization, validation, transactions, matching, Firestore/Storage rules and indexes.
- tests/: unit/emulator scenarios and optional local browser checks.
- public/: branding and offline/PWA assets; no customer images.

The server uses Application Default Credentials. Browser requests require authentication and App Check where configured. Admin views require a verified admin custom claim. Client Firestore writes are denied; Admin SDK authorization is enforced separately.

## Installation
Use Node.js 24 and npm. Java 21+ and Firebase CLI are required for emulator tests.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. Populate settings with your own isolated development project. No live API keys or service accounts are included. Without configured Firebase/Maps services, integrations are unavailable.

## Validation
```sh
npm run lint
npm run typecheck
npm run build
```

For tests, set GCLOUD_PROJECT=demo-hamtdaa and NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-hamtdaa, then run:

```sh
firebase emulators:exec --only auth,firestore --project demo-hamtdaa "npm test"
```

Ports: Auth 9198, Firestore 8189. Tests clear only the demo project's emulator data; do not connect them to a live database. Optional browser scripts require a separately configured local server, Microsoft Edge and Maps settings; they are not claimed as CI coverage.

## Privacy, security and deployment
Read SECURITY.md and DEPLOYMENT.md. Before production, complete consent, location/document retention, deletion/anonymization, incident-response and cost controls. Account deletion does not currently erase all related ride/chat history. Real SMS, GPS, Maps/Routes and document verification require separate staging acceptance.

The preparation does not deploy Firebase resources or change the original app directory. Original screenshots, logs, .env.local and production Firebase project selection are excluded.

## Contributions and license
See CONTRIBUTING.md. Keep business data and credentials private. Existing ISC package metadata is preserved; ownership and a standalone source license require owner review before any public release. No license change or public redistribution grant is made here.

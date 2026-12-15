# Security

Hamtdaa is a private carpool MVP, not a production safety or identity-verification service. Report vulnerabilities privately to the repository owner; never post phone numbers, location trails, document photos, authentication tokens or live configuration in issues.

Admin SDK bypasses Firestore rules. Server authorization, App Check and transaction invariants must be tested independently. Phone/SMS, Google Maps and Routes APIs require restricted, separately managed credentials and quotas. No credentials are included in this repository.

Before production, establish consent, retention, deletion/anonymization and incident-response policies for rides, precise locations, conversations, complaints and driver documents. Account deletion alone does not erase all related historical records. Review DEPLOYMENT.md; do not deploy automatically from this preparation.

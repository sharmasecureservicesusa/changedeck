# ChangeDeck

Network configuration change planner and review tool with baseline diffs and rollback plans.

## Overview

ChangeDeck provides a structured review and approval workflow for network and infrastructure configuration updates. An operator selects a target device, pastes candidate configurations, and reviews side-by-side diffs against the recorded baseline. A separate reviewer evaluates the revision, rollback plan, and verification checklist before the change can be recorded as applied.

### Features
- **Device Baseline Snapshots**: Maintain immutable configuration baselines (FRR, nftables, interfaces) without active device polling.
- **Side-by-Side Diffs**: Line-numbered side-by-side diffing highlighting additions, removals, and whitespace modifications.
- **Enforced Segregation of Duties**: The author of a change cannot approve their own revisions.
- **Conflict Prevention**: Rejects stale approvals (HTTP 409) if the underlying device baseline or revision shifted.
- **Complete Audit Trail**: Immutable revision history and event log tracking review decisions, rollback plans, and applied outcomes.

## Quick Start (Docker Compose)

1. Copy environment configuration:
   ```bash
   cp .env.example .env
   ```

2. Start the application:
   ```bash
   docker compose up --build
   ```

3. Access the web interface:
   - URL: [http://localhost:3000](http://localhost:3000)
   - Admin Login: `admin@netops.local` / `changedeck_admin_password`
   - Operator: `operator@netops.local` / `changedeck_operator_password`
   - Reviewer: `reviewer@netops.local` / `changedeck_reviewer_password`

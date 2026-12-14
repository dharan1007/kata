# Local research worker

KATA includes a foreground Node.js 24 worker for recurring real research searches. It calls the same `searchResearch` adapter as KATA's research tool and stores schedules, occurrence history, and returned provider results in SQLite. It does not start a server or contact a KATA-hosted service.

## Set up a schedule

Run from the KATA directory:

```powershell
node bin/kata-worker.mjs schedule --id weekly-papers --query "agent evaluation methods" --every 1d --source openalex --limit 8
node bin/kata-worker.mjs list
node bin/kata-worker.mjs worker
```

The first occurrence becomes due one interval after the schedule is created. Add `--now` when creating the schedule to make the first occurrence due immediately; this does not change later intervals. The foreground worker checks every 30 seconds. Use `worker --once` to run currently due work and exit, or change the polling interval with `--poll-ms 60000`. A missed interval is coalesced into one current search; the occurrence's `coalescedCount` reports how many later intervals were skipped. This avoids an unbounded burst after a long outage. A worker crash leaves the occurrence leased until expiry, after which another worker can reclaim it; `attempt` shows that recovery. Because these operations only search providers, a lease recovery may repeat a read request, while a completed occurrence is never claimed again.

Schedule IDs are unique and cannot overwrite existing definitions. Disable a schedule with `node bin/kata-worker.mjs disable --id weekly-papers`. Disabling prevents new claims and invalidates active leases. An in-flight provider request may finish, but the disabled occurrence cannot commit data. Use `resume --id weekly-papers` to resume. The last 100 finished runs per schedule are retained. Reduce the results limit if a response exceeds 32 MiB.

## Inspect saved results

```powershell
node bin/kata-worker.mjs results --id weekly-papers --limit 10
```

Results are read from SQLite after restart, including the real normalized works and provider metadata returned by the adapter. Failures are stored with an explicit error code and are never presented as empty successful searches. Failed occurrences are not automatically retried; the next scheduled occurrence proceeds normally.

## Storage and authority

The default database is `%USERPROFILE%\.kata\worker.sqlite` on Windows and `~/.kata/worker.sqlite` on macOS/Linux. Set `KATA_WORKER_DB` or pass `--db PATH` to select a different local file. Back up that file while the worker is stopped, or use the SQLite online backup API for an active database. Keep it on a local disk with access restricted to the intended OS account; SQLite locking behavior on network filesystems is outside the supported scope. The database contains research queries and result metadata; do not store credentials in queries. KATA does not add or read provider secrets for this worker.

The person controlling the OS account running this CLI is the operator. There is no remote scheduler API, application-level identity, hosted execution, or multi-user authorization boundary. Run it only under an OS account authorized to make the configured provider requests. Stop the foreground process with Ctrl+C. A user-level system service or Windows Task Scheduler can start this command, but those service configurations are outside this feature.

Search source may be `openalex`, `crossref`, or `both`. Query length and result count are bounded by the existing KATA research adapters. The worker uses only the existing provider connectors and their upstream error behavior.

## Schedule a reviewed workflow

In Teach, review the installed workflow and choose **Export workflow JSON**. The only permitted worker input is one paper ID. The workflow must save the selected paper first and may assign priority and fixed tags. Each occurrence builds its own library from the live results. Partial provider coverage prevents the workflow from being applied. Notes, browser actions, variable tags, arbitrary URLs and access to your browser library are excluded.

Run `node bin/kata-worker.mjs inspect --program climate_review.kata.json`. Review each operation and the digest. To approve that file, pass `--program climate_review.kata.json --approve-sha256` followed by its digest in the schedule command. An edited program needs review under a new schedule ID. The digest covers the parsed definition serialized by KATA. It detects changes and is not a signature. Only use a file and local database controlled by your account. The database stores the reviewed definition. Later changes to the original file have no effect.

Use `worker --once` for one bounded batch, or `worker` for ongoing execution. Intervals are elapsed UTC durations, so a day is 24 hours even at daylight saving changes. A failed occurrence causes the single-batch command to exit unsuccessfully. Use `results --id` with the schedule ID to read the receipt and saved papers. Keep the account and directory private. For a group, see [Team administration](TEAM.md).

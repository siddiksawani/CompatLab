import { DocumentLayout } from "../../components/section-navigation";
import { pageMetadata } from "../../server/metadata";

export const metadata = pageMetadata(
  "Privacy and retention",
  "What CompatLab retains for anonymous scans, public reports and operational logs, and how to request removal.",
  "/privacy",
);
export default function Privacy() {
  return (
    <DocumentLayout
      sections={[
        { id: "requests", label: "Request handling" },
        { id: "retention", label: "Retention" },
        { id: "accounts", label: "Accounts" },
        { id: "providers", label: "Service providers" },
        { id: "removal", label: "Corrections and removal" },
        { id: "assertions", label: "Behavioral evidence" },
      ]}
    >
      <h1>Privacy and retention</h1>
      <p>
        Anonymous package discovery and report viewing require no email or account. Package reports,
        artifact identities and recorded observations are public. Do not put secrets or personal
        data in public package contents or output.
      </p>
      <h2 id="requests">Request handling</h2>
      <p>
        The <a href="/scan">project checker</a> downloads public report summaries. Files and pasted
        text are read in your tab. The terminal command <code>npx compatlab</code> uses npm to
        download the checker and requests the same public catalog from CompatLab. Neither sends file
        contents or dependency names for matching. The CLI sends no usage events. Its output can
        contain private names, so review it before sharing logs. Opening a report or version link
        makes a normal page request.
      </p>
      <p>
        The ingress uses your network address to limit abuse. Admission stores a keyed identifier
        that rotates daily, groups IPv6 addresses by /64, and is removed after seven days. Raw
        addresses are not stored in the catalog. The default deployment does not log successful
        requests. Proxy error diagnostics exclude request objects (including addresses, URLs and
        headers), user IDs, response headers and raw error fields. There is no advertising or
        third-party browser analytics integration.
      </p>
      <p>
        For successful package-version lookups, we retain the public package name, exact version,
        UTC day and whether current, earlier or no eligible evidence was available. Repeated lookups
        of the same package, version and availability count at most once per ten-minute window
        across all visitors. These totals include automated clients and are not visitor or
        unique-user counts. We store no address, cookie, user agent, referrer or search text with
        them. Collection is best effort, capped at 1,000 package/version/availability rows per day,
        and expires after 30 UTC days. Viewing evidence never submits a scan; an operator reviews
        missing evidence before adding packages to the separate coverage queue.
      </p>
      <h2 id="retention">Retention</h2>
      <p>
        With JavaScript enabled, the website sends first-party signals for visible page views,
        searches, version selections, opened evidence and successful share-link copies. We count
        clicks to the project checker, example use, file selections and input errors separately. The
        first successful comparison of each file or submitted paste sends an all, some or no exact
        matches category. Opening an exact match sends a separate signal. Examples and filter
        changes do not count as checks. We send no error details, file names, contents or dependency
        counts. Only fixed action and page categories, a coarse document-referrer group, a voluntary
        research flag and an automation flag are sent. No search text, package name, report ID, full
        URL, clipboard content, cookie or visitor/session identifier is sent with these signals. We
        honor browser Global Privacy Control and Do Not Track signals.
      </p>
      <p>
        These categories count at most once per shared ten-minute window across visitors and
        replicas, expire after 30 UTC days and are limited to 756 possible rows per day. Collection
        is best effort; blocked scripts, network errors and rate limits can lose signals. Research
        and automation flags can be incomplete or forged. An unflagged signal is not proof of a
        human, a conversion or a useful visit. The receiver briefly uses a rotating keyed network
        identifier for an in-memory abuse limit; it is discarded when the minute changes and is
        never stored with the activity.
      </p>
      <p>
        We also keep aggregate ten-minute activity windows for package pages, report pages, public
        API reads and MCP evidence tools. We record the UTC day, the read surface, whether evidence
        was available, an immediate referrer group (such as search, GitHub or internal), and a
        voluntarily supplied research marker. We discard the full referrer URL and user agent after
        choosing those fixed categories. These records contain no visitor identifier, package name,
        report ID or browsing history, and expire after 30 UTC days. They include bots and repeat
        reads; they do not measure people, conversions or usefulness.
      </p>
      <ul>
        <li>
          Reports, exact locks, identities and provenance remain available indefinitely. Operators
          can invalidate reports and remove retained package logs after reviewing a request.
        </li>
        <li>
          Sanitized package logs expire after 30 days. The report remains available after log
          expiry.
        </li>
        <li>
          Sealed workspaces and installer caches are retained for at most seven days within the
          worker storage cap. Reproduction availability is shown separately.
        </li>
        <li>
          Service logs rotate within configured storage limits. Proxy diagnostics use two files,
          each rotating at 10 MiB with at most three older compressed files. Rotated files older
          than 14 days are removed on rotation; the active file can contain older entries. Operator
          and security audit events are retained for 180 days.
        </li>
        <li>
          Encrypted database backups are retained for seven days. Deleted identifiers or logs can
          remain in those backups until they expire.
        </li>
      </ul>
      <h2 id="accounts">Maintainer accounts</h2>
      <p>
        <a href="/account">Maintainer tools are coming soon.</a> GitHub sign-in, repository linking,
        release monitoring and email alerts are not available on the public website. We will explain
        their data handling and account controls before they become available.
      </p>
      <h2 id="providers">Service providers</h2>
      <p>
        Discovery requests public npm registry metadata. The control service may send fixed
        operational error names to an operator-configured Sentry endpoint. It does not send package
        contents, request bodies, credentials, network addresses or user profiles to error tracking.
      </p>
      <h2 id="removal">Corrections and removal</h2>
      <p>
        For an incorrect report or public content removal request,{" "}
        <a href="https://github.com/siddiksawani/CompatLab/issues">open a repository issue</a> with
        the report URL and reason. Send sensitive security details through the{" "}
        <a href="/security">private disclosure process</a>. Removal does not rewrite the original
        compatibility classification. Log removal retains the report's structured observations and
        provenance; invalidation marks the report as unsuitable for reuse. The operator audits the
        reason. Do not include sensitive content in a public issue.
      </p>
      <h2 id="assertions">Retained behavioral evidence</h2>
      <p>
        A report may include historical named assertions from public GitHub commits. Their source,
        fixture hashes, approved capabilities and results remain part of the public evidence.
        Registering new maintainer assertions through the website is not available yet.
      </p>
    </DocumentLayout>
  );
}

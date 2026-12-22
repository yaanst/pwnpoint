import { type BaseMetrics, parseVector } from '../cvss/cvss31';
import type { LibraryEntry } from './model';

/**
 * Generic write-ups offered on an empty library, in English. The ids and the date are fixed on
 * purpose: when colleagues share libraries, the same starter entry is recognised, and any version
 * someone edited is newer than the original, so it wins.
 */
const STARTER_DATE = Date.UTC(2026, 0, 1);

type Starter = Required<
  Pick<
    LibraryEntry,
    'title' | 'category' | 'description' | 'impact' | 'steps' | 'references' | 'recommendation'
  >
> & { id: string; vector: string };

function metrics(vector: string): BaseMetrics {
  const r = parseVector(`CVSS:3.1/${vector}`);
  if (!r.ok) throw new Error(r.errors.join(' '));
  return r.metrics;
}

const STARTERS: readonly Starter[] = [
  {
    id: 'smb-signing',
    title: 'SMB signing not required',
    category: 'NET',
    // Adjacent network and high complexity: a victim's authentication must be captured and relayed.
    vector: 'AV:A/AC:H/PR:N/UI:N/S:U/C:H/I:H/A:H',
    description:
      'Several Windows hosts accept SMB sessions without requiring message signing. Signing proves that each message comes from the authenticated client; without it, a server cannot tell a genuine session from one relayed by an attacker.',
    impact:
      'An attacker on the internal network can relay the authentication of a user or computer to these hosts and act with its rights. If the relayed account is a local administrator, the attacker can read files, extract credentials and run code on the host, without knowing any password.',
    steps: [
      'List the hosts that do not require SMB signing, for example with the `smb2-security-mode` script of Nmap.',
      'Start an NTLM relay tool that targets these hosts.',
      'Obtain an authentication from a user or computer, for example through name resolution poisoning or authentication coercion.',
      'Confirm that the relayed session is accepted and note the rights it gives.',
    ],
    references: ['MITRE ATT&CK T1557.001', 'CWE-345'],
    recommendation: {
      title: 'Require SMB signing on all Windows hosts',
      description:
        'Enable **Microsoft network server: Digitally sign communications (always)** and the matching client setting by Group Policy.\n- Start with servers, then workstations.\n- Identify devices that do not support signing (old printers, NAS) first and isolate or replace them.',
    },
  },
  {
    id: 'llmnr-nbtns',
    title: 'LLMNR and NBT-NS name resolution poisoning',
    category: 'NET',
    // The hash still has to be cracked or relayed: high complexity, confidentiality only.
    vector: 'AV:A/AC:H/PR:N/UI:N/S:U/C:H/I:N/A:N',
    description:
      'Windows hosts use LLMNR and NBT-NS when DNS cannot resolve a name. These protocols send the question to the whole local network and trust the first answer, whoever sends it.',
    impact:
      'An attacker on the same network segment can answer these requests, make hosts authenticate to their machine and collect NetNTLM responses. Weak passwords can then be cracked offline, and the authentications can be relayed to hosts that do not require signing.',
    steps: [
      'Connect to a user network segment and listen for LLMNR and NBT-NS requests.',
      'Answer the requests with a poisoning tool such as Responder.',
      'Collect the NetNTLMv2 responses received.',
      'Try to crack them offline with a wordlist to measure password strength.',
    ],
    references: ['MITRE ATT&CK T1557.001', 'CWE-290'],
    recommendation: {
      title: 'Disable LLMNR and NBT-NS',
      description:
        '- Disable LLMNR by Group Policy: **Turn off multicast name resolution**.\n- Disable NetBIOS over TCP/IP on every network interface, through DHCP options or a script.\n- Check first that no old application depends on NetBIOS names.',
    },
  },
  {
    id: 'kerberoasting',
    title: 'Kerberoastable service accounts with weak passwords',
    category: 'AD',
    // Needs a domain account, and the password must be cracked offline.
    vector: 'AV:N/AC:H/PR:L/UI:N/S:U/C:H/I:H/A:H',
    description:
      'User accounts used by services have a Service Principal Name (SPN). Any domain user can request a Kerberos service ticket for them; part of the ticket is encrypted with a key derived from the account password. Some of these passwords are weak enough to be recovered offline.',
    impact:
      'An attacker with any domain account can recover the password of these service accounts without triggering a lockout. Service accounts often have high privileges on servers or in the domain, so this can lead to privilege escalation and, in the worst case, to the control of the domain.',
    steps: [
      'With a standard domain account, list the user accounts that have an SPN.',
      'Request a service ticket for each one.',
      'Try to crack the tickets offline with a wordlist and rules.',
      'For each recovered password, check the groups and rights of the account.',
    ],
    references: ['MITRE ATT&CK T1558.003', 'CWE-521'],
    recommendation: {
      title: 'Protect service accounts against Kerberoasting',
      description:
        '- Move services to group Managed Service Accounts (gMSA), whose passwords are long, random and changed automatically.\n- Where this is not possible, set random passwords of at least 25 characters.\n- Remove unused SPNs and unnecessary privileges.\n- Use AES encryption instead of RC4, and monitor unusual volumes of service ticket requests (event 4769).',
    },
  },
  {
    id: 'adcs-esc1',
    title: 'AD CS certificate template allows impersonation (ESC1)',
    category: 'AD',
    vector: 'AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H',
    description:
      'A certificate template of Active Directory Certificate Services lets low-privileged users enrol, lets the requester choose the subject of the certificate, allows client authentication and needs no approval. This combination is known as ESC1.',
    impact:
      'Any user allowed to enrol can request a certificate in the name of another account, including a domain administrator, and use it to authenticate as that account. This gives full control of the domain. The certificate stays valid after a password change, until it expires or is revoked.',
    steps: [
      'With a standard domain account, list the published certificate templates and their enrolment rights.',
      'Find a template that allows client authentication, lets the requester supply the subject and needs no manager approval.',
      'Request a certificate with the name of a privileged account agreed with the client as alternative subject.',
      'Authenticate with the certificate and confirm the identity obtained.',
    ],
    references: ['MITRE ATT&CK T1649', 'CWE-295', 'SpecterOps, Certified Pre-Owned (2021)'],
    recommendation: {
      title: 'Harden AD CS certificate templates',
      description:
        '- Disable **Supply in the request** for the subject name on templates that allow authentication.\n- If it is needed, require manager approval and limit enrolment to a dedicated group.\n- Unpublish unused templates.\n- Review the certificates already issued from this template and revoke suspicious ones.',
    },
  },
  {
    id: 'default-credentials',
    title: 'Default credentials on an administration interface',
    category: 'SYS',
    vector: 'AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H',
    description:
      'An administration interface accepts the user name and password set by the vendor. These credentials are published in the product documentation and in public lists.',
    impact:
      'Anyone who can reach the interface can log in as an administrator, read and change the configuration, interrupt the service and, depending on the product, run commands on the system or use it to reach other systems.',
    steps: [
      'Identify the product from its login page or service banner.',
      'Look up the default credentials in the vendor documentation.',
      'Log in with them and note the privileges obtained.',
    ],
    references: ['MITRE ATT&CK T1078.001', 'CWE-1392'],
    recommendation: {
      title: 'Change default credentials and restrict administration interfaces',
      description:
        '- Replace every default password with a unique one kept in a password vault.\n- Make this change part of the installation procedure.\n- Allow administration interfaces only from a dedicated administration network.\n- Check the access logs for past use of the default account.',
    },
  },
  {
    id: 'missing-mfa',
    title: 'No multi-factor authentication on remote access',
    category: 'NET',
    // The attacker must first obtain a valid password: high complexity.
    vector: 'AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:H/A:N',
    description:
      'A remote access service exposed on the internet (VPN, remote desktop gateway or webmail) only asks for a user name and a password. No second factor is requested.',
    impact:
      'One password obtained through phishing, a data leak or password spraying is enough to enter the internal network or read company data from the internet, with the rights of the user.',
    steps: [
      'Identify the remote access services exposed on the internet.',
      'Log in with a valid test account from an external, unknown device.',
      'Confirm that no second factor is requested.',
      'Check whether other protocols or portals give the same access with a password only.',
    ],
    references: ['MITRE ATT&CK T1133', 'MITRE ATT&CK T1078', 'CWE-308'],
    recommendation: {
      title: 'Enforce multi-factor authentication on all remote access',
      description:
        '- Require a second factor for every user and service provider, administrators first.\n- Prefer phishing-resistant methods (FIDO2 security keys, certificates) over SMS codes.\n- Block older protocols that cannot ask for a second factor.\n- Alert on failed second factors and on logins from unusual places.',
    },
  },
  {
    id: 'outdated-tls',
    title: 'Outdated TLS versions and weak cipher suites',
    category: 'SYS',
    // Interception position plus a practical attack needed: high complexity, partial impact.
    vector: 'AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:L/A:N',
    description:
      'The service accepts TLS 1.0 or TLS 1.1, which are deprecated (RFC 8996), or cipher suites that are no longer considered safe, such as those based on 3DES, RC4 or CBC mode with SHA-1.',
    impact:
      'An attacker able to intercept the traffic may exploit known weaknesses of these protocols to read or alter part of the exchanges. The attack is difficult in practice, but the configuration does not follow current standards and can be a compliance issue.',
    steps: [
      'List the protocol versions and cipher suites that the service accepts with a TLS scanner such as `testssl.sh` or `sslscan`.',
      'Confirm that a connection limited to TLS 1.0 or TLS 1.1 succeeds.',
    ],
    references: ['RFC 8996', 'CWE-326', 'CWE-327'],
    recommendation: {
      title: 'Allow only TLS 1.2 and TLS 1.3 with strong cipher suites',
      description:
        '- Disable SSL 3.0, TLS 1.0 and TLS 1.1.\n- With TLS 1.2, keep only suites with forward secrecy and authenticated encryption (ECDHE with AES-GCM or ChaCha20-Poly1305).\n- Check the logs for old clients before the change.',
    },
  },
  {
    id: 'sql-injection',
    title: 'SQL injection',
    category: 'WEB',
    vector: 'AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H',
    description:
      'A parameter sent by the user is added to an SQL query without being separated from its code. By sending SQL syntax in this parameter, without being logged in, it is possible to change the query that the database runs.',
    impact:
      'An attacker can read the whole database, including personal data and password hashes, and change or delete records. Depending on the database and its rights, they may also bypass authentication or run commands on the server.',
    steps: [
      'Send a single quote in the parameter and note the error or the change in the response.',
      'Compare the responses to a condition that is always true and one that is always false.',
      'Extract the version of the database as proof, without reading real data.',
    ],
    references: ['CWE-89', 'OWASP Top 10 2021, A03 Injection', 'MITRE ATT&CK T1190'],
    recommendation: {
      title: 'Use parameterised queries for all database access',
      description:
        '- Replace string concatenation with prepared statements or a safe ORM, everywhere and not only on this parameter.\n- Check the type and format of input on the server.\n- Give the application a database account with only the rights it needs.\n- Hide database errors from users.',
    },
  },
  {
    id: 'stored-xss',
    title: 'Stored cross-site scripting (XSS)',
    category: 'WEB',
    vector: 'AV:N/AC:L/PR:L/UI:R/S:C/C:L/I:L/A:N',
    description:
      'Text entered by a logged-in user is stored, then shown to other users without being encoded for HTML. JavaScript placed in this text runs in the browser of everyone who opens the page.',
    impact:
      'An attacker with a simple account can act in the application as the users who view the page, read the data they can see or show them a false login form. If an administrator opens the page, the attacker can gain their rights in the application.',
    steps: [
      'Log in with a standard account and open a form whose content other users can see.',
      'Save a harmless test payload, for example `<img src=x onerror=alert(document.domain)>`.',
      'Open the page with a second account and confirm that the script runs.',
    ],
    references: ['CWE-79', 'OWASP Top 10 2021, A03 Injection'],
    recommendation: {
      title: 'Encode user content on output and add a Content Security Policy',
      description:
        '- Encode data for the place where it is shown (HTML, attribute, JavaScript, URL), preferably with the automatic encoding of the template engine.\n- When formatted text is needed, clean it on the server with a maintained library and a list of allowed tags.\n- Add a strict Content Security Policy as a second barrier.\n- Set the `HttpOnly` flag on session cookies.',
    },
  },
  {
    id: 'idor',
    title: 'Access to other users’ data by changing an identifier (IDOR)',
    category: 'WEB',
    // Read access only: raise I if records can also be changed.
    vector: 'AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N',
    description:
      'The application uses an identifier from the request to load a record but does not check that the record belongs to the logged-in user. Changing the identifier returns the data of other users.',
    impact:
      'Any logged-in user can read the records of all the others. When identifiers are sequential, the whole set can be downloaded with a simple script. Exposed personal data may have to be reported to the data protection authority.',
    steps: [
      'Create two test accounts, each with its own record.',
      'Log in with the first account and open its record; note the identifier in the request.',
      'Replace it with the identifier of the second account’s record.',
      'Confirm that the response contains the data of the second account.',
    ],
    references: ['CWE-639', 'OWASP Top 10 2021, A01 Broken Access Control'],
    recommendation: {
      title: 'Check access rights on the server for every record',
      description:
        '- For each request, check on the server that the logged-in user may read or change this record.\n- Put this check in one shared component, denying access by default.\n- Add automated tests that try to open another user’s records.\n- Random identifiers make guessing harder but do not replace the check.',
    },
  },
  {
    id: 'unpatched-service',
    title: 'Internet-facing service with a known critical vulnerability',
    category: 'SYS',
    vector: 'AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H',
    description:
      'A service exposed on the internet runs a version affected by a public vulnerability that allows code to be run remotely without authentication. The vendor has published a fix that is not installed.',
    impact:
      'An attacker can take control of the server from the internet with a public exploit, read the data it handles and use it as an entry point to the internal network. Such vulnerabilities are widely scanned for and exploited, often within days of their publication.',
    steps: [
      'Identify the product and its version from the service banner or response.',
      'Compare the version with the vendor’s security advisory.',
      'Confirm the vulnerability with a check that does not disturb the service, after agreement with the client.',
    ],
    references: ['MITRE ATT&CK T1190', 'CWE-1395'],
    recommendation: {
      title: 'Update internet-facing services and set patching deadlines',
      description:
        '- Install the vendor’s fix now, or take the service off the internet until it is done.\n- Look for signs of an earlier compromise on the server.\n- Keep an inventory of internet-facing services and follow the vendors’ advisories.\n- Set a maximum delay for critical fixes on these services, for example 72 hours.',
    },
  },
  {
    id: 'local-admin-rights',
    title: 'Excessive local administrator rights',
    category: 'WIN',
    vector: 'AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H',
    description:
      'Standard users, or groups that contain many of them, are members of the local Administrators group on workstations or servers although their work does not require it.',
    impact:
      'Malware run by one of these users gets full control of the machine at once: it can turn off security tools, extract the credentials of other users who logged in, and use them to move to other systems.',
    steps: [
      'List the members of the local Administrators group on a sample of machines.',
      'Expand the domain groups found to get the real list of users.',
      'Compare it with the list of people who administer these machines.',
    ],
    references: ['MITRE ATT&CK T1078', 'CWE-250', 'CWE-269'],
    recommendation: {
      title: 'Remove unnecessary local administrator rights',
      description:
        '- Remove users and broad groups from the local Administrators group, and manage its content by Group Policy.\n- Give administrators a separate account for administration tasks.\n- Use Windows LAPS to give each machine a unique local administrator password.\n- For the few applications that need higher rights, use a privilege elevation tool with approval.',
    },
  },
];

/** The starter entries. A new copy each time. */
export function starterEntries(): LibraryEntry[] {
  return STARTERS.map(({ id, vector, ...content }) => ({
    ...structuredClone(content),
    id: `starter-${id}`,
    cvss: metrics(vector),
    cvssRated: true,
    language: 'en',
    createdAt: STARTER_DATE,
    updatedAt: STARTER_DATE,
  }));
}

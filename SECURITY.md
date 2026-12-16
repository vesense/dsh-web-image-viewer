# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem. Use GitHub's private
vulnerability reporting in this repository (**Security → Report a vulnerability**)
and include:

- affected version;
- reproduction steps;
- what an attacker could do;
- any suggested fix.

## Scope and trust boundary

This plugin downloads images from URLs found in web content returned by
`web_fetch`. Page content is untrusted input. The plugin sends no cookies or
user credentials and stores images through DSH's attachment store, but it does
make outbound HTTP(S) requests from the DSH host to those URLs — including
private/loopback addresses if a page points there. For hostile or multi-tenant
deployments, restrict network egress at the host level.

The plugin does not read local files, execute page scripts, or send
conversation data to third parties. It has no telemetry.

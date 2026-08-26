# Cut V2 over on hello

There is no production mail that must remain available and the Operator accepts temporary downtime, so V2 will replace the current application and use `hello@rodrigouroz.com` for real acceptance rather than maintaining a parallel Worker, hostname, and test Address. Implementation still verifies behavior locally and through automated tests before deployment, but production routing and the primary hostname become the final integration environment during the cutover.

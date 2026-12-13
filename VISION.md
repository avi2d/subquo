# Vision

People can see how much quota remains on each named AI coding account without mistaking missing information for spare capacity.
This matters to people who run coding agents across several paid accounts and decide where to start each job.
subquo reports only what it can establish about accounts on the local machine.

## Report evidence, not recommendations

- Preserve the meaning and scope of each limit.
  Never rank accounts, declare a job feasible or decide how much quota a job needs.
  Each reader must supply its own policy.

## Respect the account boundary

- Treat the owner's explicit choice of account as the boundary of consent.
  Never substitute another identity, even when it works.
  An ambiguous account can go unmeasured.

## Leave authority over sign-in with the owner

- Let the owner decide when the vendor may renew an idle login.
  Measuring quota never authorizes a change to a login.
  An expired login can leave quota unknown until the owner acts.

## Prefer privacy to diagnostic detail

- Disclose only what a reader needs to interpret a measurement.
  Never expose a credential, a private account identity or arbitrary vendor text.
  A failure can give less detail than the vendor supplied.

## Distinguish uncertainty from capacity

- Treat a current measurement as evidence only for the limits it covers.
  Never turn an unknown limit, an expired measurement or a scheduled reset into proof of available quota.
  A reader may pass over an account that still has room.

## Keep access independent of collection

- Let readers see the last complete report even when a provider is unreachable.
  Never make access depend on collection finishing.
  A reader may see older data and must be able to tell its age.

## Scope

- The scheduler chooses the account, minimum quota and spending order for each job.
- The machine's scheduler decides when to collect quota.
- External tools move reports between machines, identify their sources and decide whether two reports describe the same subscription.
- Vendor tools own sign-in, credential storage and renewal.
- Usage trackers count tokens and estimate costs.

A change aligns when it makes reported quota, its age or the reason it is missing more trustworthy.
A change should be resisted when it makes subquo choose where work runs, manage logins or conceal uncertainty.

# TB-13 · Independent R1 review

**[R1 · Changes needed](r1-verification-2027-01-02.md#tb-13)** for #50 `47de63ab` · 2 January 2027. See the linked evidence before using earlier notes.

## R2 check of 47de63ab · Superseded by R1

**[R1’s two findings](r1-verification-2027-01-02.md) at this head stand.** R2 only read the change, and missed the second one. The first is the gap R2 mentions at the end of this section, and R1 showed that it does click.

Checked [#50](https://github.com/asifff113/The-Boss/pull/50) at `47de63abc90b02ec86414c92a22ddcb0460c760a`. 12 of 12 tests pass, and the new test fails on the code before it. It covers R1’s three cases below. Focus is read again after the second inspection and right before input, the group is compared, and a crop needs a tested route and an unresolved region. R2 read the change and added no cases of its own. If an adapter’s `inspect` returns only the one control, the check for a second matching control can’t run, so the real adapter must return the full list. R2 ran synthetic cases on Node 22 with no real window, input or microphone.

**Changes needed** · [#50](https://github.com/asifff113/The-Boss/pull/50) · `feat/tb-13-text-desktop` · `808a94d231c2fc16107ecb4bceb2c3e436ed9c2f` · B owns fixes.

I ran eight isolated Node 24 probes with mocked accessibility, capture, approval and dispatch. I bypassed local command and recording detection. No real screen, input or provider was used.

1. [Final target check](https://github.com/asifff113/The-Boss/blob/808a94d231c2fc16107ecb4bceb2c3e436ed9c2f/app/text-desktop.js#L457-L520) and [dispatch](https://github.com/asifff113/The-Boss/blob/808a94d231c2fc16107ecb4bceb2c3e436ed9c2f/app/text-desktop.js#L815-L838). Require approval on window A. During the second asynchronous inspection, switch foreground to B while returning the valid control from A. One click reached dispatch with B active. Switching before the second check or aborting during inspection correctly prevented input. Recheck focus after inspection and bind dispatch to the original window.
2. [Identity](https://github.com/asifff113/The-Boss/blob/808a94d231c2fc16107ecb4bceb2c3e436ed9c2f/app/text-desktop.js#L236-L248). Give two Save buttons distinct Alpha and Beta groups. Approve Alpha, then have inspection return Beta with the same ID, label and geometry. One click still reached dispatch, just like the unchanged control. Recheck the distinguishing group and uniqueness.
3. [Crop gate](https://github.com/asifff113/The-Boss/blob/808a94d231c2fc16107ecb4bceb2c3e436ed9c2f/app/text-desktop.js#L859-L912). With only those labeled buttons and route approval, request an unrelated 100×100 box at (600,600). Capture and vision callbacks both ran with image capability omitted and with it tested. Denying approval stopped both. Require a tested route and bind the crop to an unresolved region before capture.

Add zero-dispatch and zero-capture regressions. The benchmark estimates cost and time. Runtime integration and actual savings remain unverified.

[CI](https://github.com/asifff113/The-Boss/actions/runs/53218447163) passed Windows. Ubuntu, macOS and two-screen failures also occur on [main](https://github.com/asifff113/The-Boss/actions/runs/53218206337).

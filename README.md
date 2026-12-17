# PrismLink

An experimental visible file transfer for a Mac display and an iPhone camera. Both endpoints speak the same custom protocol. CIMBAR and ordinary QR readers cannot read it.

## First run

1. On the Mac, open index.html directly in Safari or use Launch.command. No server or packages are required. If macOS does not open the unsigned launcher, open index.html directly.
2. On iPhone, open the HTTPS copy of index.html in Safari and tap Receive. Alternatively, on a development Mac with Xcode, run `sh Build-iPhone.command`. Open the generated PrismLink.swiftpm in Xcode, choose your signing team and unique bundle identifier, select a paired iPhone and run. The optional SwiftUI app embeds the local web decoder in WebKit and provides a share sheet. Xcode signing and camera use need physical device testing. Re-run the script to copy changes after editing the sources. Keep signing details out of the public repo.
3. Choose Safe on the Mac and leave Repair at 25%. The phone detects the grid when the transfer starts. Turn the phone landscape before starting the camera. Support it on a stand. On Mac, click Generate test, then Start display. Keep all four green squares fully visible, with one centered in each quadrant. Move nearer until the display nearly fills the camera preview. Avoid reflections. The display changes rapidly. Do not use if sensitive to flashing patterns.
4. Look at valid strips per frame. If zero, keep the camera straight on, improve focus or step back a little. The decoder expects green corners against a dark surround. It sets its color thresholds from each strip's own brightness, so dim, bright and uneven exposure still read. Avoid other green objects. The first prototypes can fail with lens distortion, screen scaling or motion.
5. Leave the sender looping until Verified appears. If a strip was misread, the SHA-256 check fails and the receiver keeps reading until it replaces that strip, so keep the sender running. Tap Save file, then save to Files. Compare the displayed SHA-256 with the sender. Reset the receiver between files; it reports when a different file is on screen. Both pages keep the screen awake where the browser allows it, and the iPhone app turns off auto-lock while open. If the camera stops, for example when the phone locks, tap Start camera to continue with the strips already received. Reloading discards progress. The sender gets no acknowledgement. Stop it manually.
6. Benchmark Balanced then Experimental with new tests before increasing the display rate. Measure elapsed time through verification and divide the file size by it. The sender's footer shows the frame rate actually displayed. The receiver shows milliseconds per camera frame for readback and decoding; near or above the camera's frame interval, frames are being skipped. The live KB/s counter measures unique accepted bytes per millisecond since the first strip, so early readings can be inflated. Test a larger nonsensitive file before attempting 155 MB.

## Performance budget

| Grid | Records per frame | Payload per frame | Ideal KB/s at 30 fps |
| --- | ---: | ---: | ---: |
| 160 × 96 | 12 | 3,648 bytes | 109.44 |
| 320 × 192 | 24 | 14,976 bytes | 449.28 |
| 640 × 384 | 48 | 60,672 bytes | 1,820.16 |

1.5 MB/s requires 24.73 complete frame equivalents per second in Experimental mode, before accounting for repeats and file metadata. These are arithmetic ceilings. The display and camera can drop frames, and high-resolution camera readback and JavaScript decoding may be limiting. No physical throughput claim. Use 20 fps as a baseline, then try 30 or higher. The default test file is 2,000,000 random bytes.

Without repair strips, every missed strip costs another full pass, so large files spend most of their time waiting for the last few strips. Repair strips remove that tail. A model of a 155,600,000-byte transfer on the 640 grid at 30 fps, with each strip lost independently, using the same slot layout and grouping as index.html:

| Strips read per pass | No repair | Repair 25% | Repair 50% |
| ---: | ---: | ---: | ---: |
| 99% | 4.2 min | 1.5 min | 1.5 min |
| 90% | 8.4 min | 1.7 min | 1.7 min |
| 70% | 13.0 min | 2.9 min | 2.5 min |
| 50% | 26.3 min | 4.7 min | 3.9 min |

More repair helps only when many strips are lost, and every rebuilt strip costs the phone about 160,000 table lookups (about 7 seconds per 155 MB on a desktop CPU when one strip in seven is rebuilt). Rebuilding runs between camera frames.

## Format and limits

A projective transform maps four marker centers to the data grid. Each cell carries two bits represented by the red and blue channels. Eight rows form a strip. Each strip contains big-endian 32-bit fields for transfer ID (first four digest bytes), envelope length and strip index, followed by a zero-padded payload and CRC-32. Bytes are whitened with (149 × index + 71) modulo 256 and displayed low pair first. Whitening keeps dark and bright cells balanced, so the receiver thresholds each strip at its own mean red and blue levels. Every pass rotates strip placement by seven to move missing data. The envelope has a SHA-256 digest, a 128-byte filename field, then the file. Strip 0 must begin with the transfer ID.

Repair strips mix in evenly between the file's strips; Repair 25% adds one repair strip for every four. Strip i belongs to group i mod G, where G is the strip count divided by 128 and rounded up, so a lost frame costs each group only a strip or two. A repair strip's index field is 0x80000000 plus a 24-bit repair number e, and its payload is the sum over GF(256), with polynomial 0x11D, of its group's strips (group e mod G), each multiplied by a nonzero coefficient. Coefficients come from xorshift32 seeded with the transfer ID XOR (e + 1) × 0x9E3779B1, after four discarded steps, as 1 + x mod 255. Every pass sends new repair numbers. Once a group's received strips and repair strips together match its size, the receiver solves for the missing strips by Gauss-Jordan elimination. A rebuilt strip counts as one read. Older receivers reject repair strips as out of range and still finish from the file's strips, and older senders simply send none. Other values of the top index byte are reserved.

The receiver accepts only strips whose CRC-32 matches exactly; nothing is repaired. Repairing single bits would let roughly one in 400,000 damaged strips through, enough to spoil large transfers. A random damaged strip still passes CRC-32 about once in 4.3 billion, so every strip is compared with later reads of it. Two identical reads lock a strip. A read that disagrees with a single earlier read replaces it. When every strip has arrived, the receiver hashes the file. On a mismatch it keeps reading, rechecks after every replacement, and stops only if the hash still fails once every strip has been read twice. The receiver sanitizes filenames. Only a matching digest enables save.

This is a prototype. No encryption, sender authentication or persistent resume. Anyone with a view of the screen can read the data. Verify the source separately and only open trusted files. No telemetry or file uploads. Use only with your own devices and files you are authorized to transfer. Memory usage can substantially exceed file size. A 200 MiB input limit does not guarantee the phone will have enough memory. Test smaller files first.

## Development

- Run `node test.mjs` with Node 22 or newer. It tests generated RGB buffers, marker detection, normal, dim, bright and uneven exposure, exact CRC rejection, reordered and missing frames, repeat recovery, a wrong strip caught by SHA-256 and replaced, locked strips, a different file on screen, grid detection, marker decoys, repair strips (one pass despite losing one frame in seven, 30% random strip loss, a damaged repair strip, a reserved scheme), SHA-256 and saved blob bytes. `SCALES=4 node test.mjs` runs one grid. Run `LARGE=1 node test.mjs` for a 155,600,000-byte case with a higher RAM requirement.
- Optional browser test with Python Playwright and Chromium installed: `python3 test.py`. This exercises browser canvas and downloads with synthetic frames, with repair strips off and at 25%. Neither test substitutes for a physical camera.
- To serve the browser receiver, enable GitHub Pages from main at / (root) in Settings → Pages, or run `sh publish.sh` in a clone with an authenticated GitHub CLI. After deployment, open the Pages URL with #receive on iPhone. Keep private files outside the repository.

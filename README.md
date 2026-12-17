# PrismLink

An experimental visible file transfer for a Mac display and an iPhone camera. Both endpoints speak the same custom protocol. CIMBAR and ordinary QR readers cannot read it.

## First run

1. On the Mac, open index.html directly in Safari or use Launch.command. No server or packages are required. If macOS does not open the unsigned launcher, open index.html directly.
2. On iPhone, open the HTTPS copy of index.html in Safari and tap Receive. Alternatively, on a development Mac with Xcode, run `sh Build-iPhone.command`. Open the generated PrismLink.swiftpm in Xcode, choose your signing team and unique bundle identifier, select a paired iPhone and run. The optional SwiftUI app embeds the local web decoder in WebKit and provides a share sheet. Xcode signing and camera use need physical device testing. Re-run the script to copy changes after editing the sources. Keep signing details out of the public repo.
3. Choose Safe on both devices. Turn the phone landscape before starting the camera. Support it on a stand. On Mac, click Generate test, then Start display. Keep all four green squares fully visible, with one centered in each quadrant. Move nearer until the display nearly fills the camera preview. Avoid reflections. The display changes rapidly. Do not use if sensitive to flashing patterns.
4. Look at valid strips per frame. If zero, check the grid, keep the camera straight on, improve focus or step back a little. The decoder expects green corners against a dark surround and fixed color thresholds. Avoid other green objects. The first prototypes can fail with lens distortion, exposure shifts, screen scaling or motion.
5. Leave the sender looping until Verified appears. Tap Save file, then save to Files. Compare the displayed SHA-256 with the sender. Reset the receiver between files or grid changes. Reloading or backgrounding may discard progress. The sender gets no acknowledgement. Stop it manually.
6. Benchmark Balanced then Experimental with new tests before increasing the display rate. Measure elapsed time through verification and divide the file size by it. The live KB/s counter measures unique accepted bytes per millisecond since the first strip, so early readings can be inflated. Test a larger nonsensitive file before attempting 155 MB.

## Performance budget

| Grid | Records per frame | Payload per frame | Ideal KB/s at 30 fps |
| --- | ---: | ---: | ---: |
| 160 × 96 | 12 | 3,648 bytes | 109.44 |
| 320 × 192 | 24 | 14,976 bytes | 449.28 |
| 640 × 384 | 48 | 60,672 bytes | 1,820.16 |

1.5 MB/s requires 24.73 complete frame equivalents per second in Experimental mode, before accounting for repeats and file metadata. These are arithmetic ceilings. The display and camera can drop frames, and high-resolution camera readback and JavaScript decoding may be limiting. No physical throughput claim. Use 20 fps as a baseline, then try 30 or higher. The default test file is 2,000,000 random bytes.

## Format and limits

A projective transform maps four marker centers to the data grid. Each cell carries two bits represented by the red and blue channels. Eight rows form a strip. Each strip contains big-endian 32-bit fields for transfer ID (first four digest bytes), envelope length and strip index, followed by a zero-padded payload and CRC-32. Single-bit repair uses CRC syndromes. Bytes are whitened with (149 × index + 71) modulo 256 and displayed low pair first. Every pass rotates strip placement by seven to move missing data. The envelope has a SHA-256 digest, a 128-byte filename field, then the file. The receiver sanitizes filenames. Only a matching digest enables save.

This is a prototype. No encryption, sender authentication, persistent resume or fountain coding. Anyone with a view of the screen can read the data. Verify the source separately and only open trusted files. No telemetry or file uploads. Use only with your own devices and files you are authorized to transfer. Memory usage can substantially exceed file size. A 200 MiB input limit does not guarantee the phone will have enough memory. Test smaller files first.

## Development

- Run `node test.mjs` with Node 22 or newer. It tests generated RGB buffers, marker detection, color shifts, CRC repair/rejection, reordered and missing frames, repeat recovery, SHA-256 and saved blob bytes. Run `LARGE=1 node test.mjs` for a 155,600,000-byte case with a higher RAM requirement.
- Optional browser test with Python Playwright and Chromium installed: `python3 test.py`. This exercises browser canvas and downloads with synthetic frames. Neither test substitutes for a physical camera.
- To serve the browser receiver, enable GitHub Pages from main at / (root) in Settings → Pages, or run `sh publish.sh` in a clone with an authenticated GitHub CLI. After deployment, open the Pages URL with #receive on iPhone. Keep private files outside the repository.

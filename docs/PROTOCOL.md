# T-money / KS X 6924 card protocol notes

T-money (and the other Korean transit purses built on **KS X 6924**, like Cashbee)
are ISO 14443-4 (ISO-DEP) smart cards that answer ISO 7816-4 APDUs. Reading the
balance and the transaction log needs **no keys**: the commands below are
unauthenticated reads. Writing (top-up, payment) needs SAM keys and is out of scope.

> These layouts come from public reverse-engineering work, mainly the
> open-source [Metrodroid](https://github.com/metrodroid/metrodroid) project.
> They are not an official spec. Every app in this repo shows the raw bytes in
> the **Advanced** pane, so you can check each decoded field yourself.

## 1. Select the purse application

```
00 A4 04 00 07 <AID> 00
```

| AID              | Issuer  |
|------------------|---------|
| `D4100000030001` | T-money |
| `D4100000140001` | Cashbee |
| `D4100000300001` | Snapper (NZ, KS X 6924 based) |

The response is an FCI template (`6F …`) holding BER-TLV data. Tag **`B0`**
holds the *purse info* block:

| Offset | Len | Field        | Encoding | Notes |
|-------:|----:|--------------|----------|-------|
| 0      | 1   | cardType     | byte     | |
| 1      | 1   | alg          | byte     | crypto algorithm id |
| 2      | 1   | vk           | byte     | key version |
| 3      | 1   | idCenter     | byte     | issuer centre |
| 4      | 8   | csn          | BCD/hex  | 16-digit card number printed on the card |
| 12     | 5   | idtr         | BCD      | transaction id |
| 17     | 4   | issueDate    | BCD      | `YYYYMMDD` |
| 21     | 4   | expiryDate   | BCD      | `YYYYMMDD` |
| 25     | 1   | userCode     | byte     | adult/child/youth… |
| 26     | 1   | disRate      | byte     | discount rate |
| 27     | 4   | balMax       | uint32 BE| maximum balance (KRW) |
| 31     | 2   | bra          | uint16 BE| branch code |
| 33     | 4   | mmax         | uint32 BE| max single payment |
| 37     | 1   | tcode        | byte     | telecom code (mobile T-money) |
| 38     | 1   | ccode        | byte     | card/company code |
| 39     | 8   | rfu          | bytes    | reserved |

## 2. Balance

```
90 4C 00 00 04   →   <4-byte big-endian balance in KRW> 90 00
```

## 3. Transaction log

Standard READ RECORD on **SFI 4**, records 1…N, until the card answers with an
error (`6A 83` record not found):

```
00 B2 <record#> 24 00          ; P2 = (SFI << 3) | 4 = 0x24
```

If the card answers `6C xx`, re-send with Le = `xx`.

Record layout (best-effort):

| Offset | Len | Field         | Encoding  |
|-------:|----:|---------------|-----------|
| 0      | 1   | type          | `01` payment/ride, `02` top-up |
| 1      | 1   | (unknown)     | |
| 2      | 4   | balanceAfter  | uint32 BE |
| 6      | 4   | sequence      | uint32 BE (transaction counter) |
| 10     | 4   | amount        | uint32 BE |
| 14     | 12  | (unknown)     | terminal / SAM ids |
| 26     | 7   | time          | BCD `YYYYMMDDhhmmss` (KST) |
| 33…    |     | (unknown)     | |

Records that are all `00` or all `FF` are empty slots.

## 4. Proprietary extra records (raw only)

```
90 78 <i> 00 10      ; i = 0x00 … 0x0F
```

These return 16-byte blocks whose meaning isn't public. The apps collect them
and show them only as raw hex in the Advanced pane.

## Dump format (`tmoney-dump/1`)

Both mobile apps export a scan as JSON. The web app imports that JSON:

```json
{
  "format": "tmoney-dump/1",
  "scannedAt": "2026-12-06T09:30:00Z",
  "platform": "android",
  "uid": "08A1B2C3",
  "aid": "D4100000030001",
  "fci": "6F31…",
  "balance": "00002710",
  "records": ["01000000…", "…"],
  "extraRecords": ["…"],
  "apduLog": [{ "label": "SELECT T-money", "command": "00A40400…", "response": "6F31…9000" }]
}
```

`fci`, `balance`, `records` and `extraRecords` hold response **data only**
(status word removed). `apduLog` holds every exchange exactly as sent and received.

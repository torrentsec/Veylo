package dev.tmoneyreader.core

import org.json.JSONArray
import org.json.JSONObject

/** Serialises a dump to the shared `tmoney-dump/1` JSON format (see docs/PROTOCOL.md). */
fun CardDump.toJson(): String = JSONObject().apply {
    put("format", format)
    put("scannedAt", scannedAt)
    put("platform", platform)
    uid?.let { put("uid", it) }
    put("aid", aid)
    put("fci", fci)
    balance?.let { put("balance", it) }
    put("records", JSONArray(records))
    put("extraRecords", JSONArray(extraRecords))
    put("apduLog", JSONArray(apduLog.map {
        JSONObject().put("label", it.label).put("command", it.command).put("response", it.response)
    }))
}.toString(2)

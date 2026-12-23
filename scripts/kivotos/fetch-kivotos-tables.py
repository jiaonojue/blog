#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
通过已配置 DIRECT 的本地直连镜像（hk.gh-proxy.org / edgeone.gh-proxy.org，含严格防外跳护栏，
0 代理流量）使用 1 MB HTTP 206 Range 多线程分片下载 arisu-archive/bluearchive-data
(global 分支) 全量剧情脚本表（自动识别 gzip/明文并解压落盘）。支持完整断点续传。
"""

from __future__ import annotations

import concurrent.futures
import gzip
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

OUT_DIR = Path(r"E:\blog-assets\_cache\kivotos\exceldb")
OUT_DIR.mkdir(parents=True, exist_ok=True)

HOSTS = ("hk.gh-proxy.org",)
PREFIX = "/https://raw.githubusercontent.com/arisu-archive/bluearchive-data/global/ExcelDB"
CHUNK_SIZE = 1024 * 1024  # 1 MB per range burst (beats single-stream throttling)
WORKERS = 8

TABLES = [
    "ScenarioModeExcel.json",
    "ScenarioModeDigestExcel.json",
    "EventContentScenarioExcel.json",
    "EventContentSeasonExcel.json",
    "AcademyFavorScheduleExcel.json",
    "ContentsScenarioExcel.json",
    "LocalizeCharProfileExcel.json",
    "LocalizeEtcExcel.json",
    "LocalizeExcel.json",
    "CharacterExcel.json",
    "BGMExcel.json",
    "ScenarioBGNameExcel.json",
    "ScenarioCharacterNameExcel.json",
    "ScenarioCharacterEmotionExcel.json",
    "ScenarioBGEffectExcel.json",
    "ScenarioTransitionExcel.json",
    "VoiceExcel.json",
    "ScenarioScriptExcel_0.json",
    "ScenarioScriptExcel_1.json",
    "ScenarioScriptExcel_2.json",
    "ScenarioScriptExcel_3.json",
]


class StrictDirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        host = (urllib.parse.urlparse(newurl).hostname or "").lower()
        if not (host == "gh-proxy.org" or host.endswith(".gh-proxy.org")):
            raise RuntimeError(f"Blocked redirect outside DIRECT allowlist: {newurl}")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), StrictDirect())


def probe_range_total(name: str) -> tuple[int | None, bytes | None]:
    """用首个 64KB Range 探测边缘缓存总字节数（兼容 206 与 200）。"""
    for attempt in range(4):
        host = HOSTS[attempt % len(HOSTS)]
        url = f"https://{host}{PREFIX}/{name}"
        try:
            req = urllib.request.Request(
                url, headers={"User-Agent": "Mozilla/5.0", "Range": "bytes=0-65535"}
            )
            with opener.open(req, timeout=20) as resp:
                cr = resp.headers.get("Content-Range") or ""
                m = re.search(r"/(\d+)$", cr)
                if resp.status == 206 and m:
                    resp.read(16)
                    return (int(m.group(1)), None)
                if resp.status == 200:
                    data = resp.read()
                    return (len(data), data)
        except Exception:
            time.sleep(0.6)
    return (None, None)


def fetch_chunk(name: str, idx: int, start: int, end: int) -> tuple[int, bytes]:
    expected = end - start + 1
    for attempt in range(6):
        host = HOSTS[(idx + attempt) % len(HOSTS)]
        url = f"https://{host}{PREFIX}/{name}"
        try:
            req = urllib.request.Request(
                url,
                headers={
                    "User-Agent": "Mozilla/5.0",
                    "Range": f"bytes={start}-{end}",
                },
            )
            with opener.open(req, timeout=25) as resp:
                if resp.status != 206:
                    raise RuntimeError(f"HTTP {resp.status}")
                data = resp.read()
                if len(data) != expected:
                    raise RuntimeError(f"short chunk {len(data)} != {expected}")
                return (idx, data)
        except Exception as e:
            if attempt == 5:
                raise RuntimeError(f"{name} chunk {idx} failed: {e}") from e
            time.sleep(0.5 * (attempt + 1))
    raise RuntimeError("unreachable")


def decode_maybe_gzip(raw: bytes) -> bytes:
    if len(raw) >= 2 and raw[0] == 0x1F and raw[1] == 0x8B:
        return gzip.decompress(raw)
    return raw


def download_table(name: str) -> None:
    dst = OUT_DIR / name
    if dst.exists() and dst.stat().st_size > 100:
        # 校验首字节确实是明文 JSON（不是未解压的 gzip）
        head = dst.read_bytes()[:4]
        if head.lstrip().startswith((b"{", b"[")):
            print(f"  {name:34s} | SKIP {dst.stat().st_size/(1024**2):.2f} MB", flush=True)
            return

    t0 = time.time()
    total, direct_data = probe_range_total(name)
    if direct_data is not None:
        decoded = decode_maybe_gzip(direct_data)
        tmp = dst.with_suffix(".json.tmp")
        tmp.write_bytes(decoded)
        os.replace(tmp, dst)
        print(f"  {name:34s} | OK {len(decoded)/(1024**2):.2f} MB (direct) in {time.time()-t0:.1f}s", flush=True)
        return

    if not total:
        raise RuntimeError(f"无法探测 {name} 大小")

    ranges = []
    pos = 0
    idx = 0
    while pos < total:
        end = min(total - 1, pos + CHUNK_SIZE - 1)
        ranges.append((idx, pos, end))
        pos = end + 1
        idx += 1

    print(f"  {name:34s} | 开始 1 MB×{len(ranges)} 并发分片 ({total/(1024**2):.2f} MB)……", flush=True)
    chunks: dict[int, bytes] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=WORKERS) as ex:
        futs = [ex.submit(fetch_chunk, name, i, s, e) for i, s, e in ranges]
        done_cnt = 0
        for fut in concurrent.futures.as_completed(futs):
            ci, cdata = fut.result()
            chunks[ci] = cdata
            done_cnt += 1
            if done_cnt % 4 == 0 or done_cnt == len(ranges):
                print(f"    {name}: {done_cnt}/{len(ranges)} 分片完成 ({time.time()-t0:.1f}s)", flush=True)

    raw = b"".join(chunks[i] for i in range(len(ranges)))
    decoded = decode_maybe_gzip(raw)
    if not decoded.lstrip()[:1] in (b"{", b"["):
        raise RuntimeError(f"{name} 解压后不是合法 JSON (first16={decoded[:16].hex()})")

    tmp = dst.with_suffix(".json.tmp")
    tmp.write_bytes(decoded)
    os.replace(tmp, dst)
    dt = max(time.time() - t0, 0.01)
    print(
        f"  {name:34s} | OK {len(decoded)/(1024**2):.2f} MB (wire {len(raw)/(1024**2):.2f} MB) "
        f"in {dt:.1f}s ({len(raw)/(1024**2)/dt:.2f} MB/s)",
        flush=True,
    )


def main() -> None:
    print(f"[kivotos-tables] 1 MB Range 并发直连拉取 {len(TABLES)} 张官方表 -> {OUT_DIR}", flush=True)
    for t in TABLES:
        download_table(t)
    total_mb = sum((OUT_DIR / t).stat().st_size for t in TABLES) / (1024**2)
    print(f"[kivotos-tables] 全部 21 张表完成！合计 {total_mb:.1f} MB。", flush=True)


if __name__ == "__main__":
    main()

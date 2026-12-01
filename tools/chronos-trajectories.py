#!/usr/bin/env python3
"""Forecast the booking trajectories with Chronos-Bolt, a real time-series foundation
model, on the CPU.

Unlike the MicroLLM lab checkpoints, Chronos-Bolt was pretrained on time series rather
than text: it takes the numbers directly, needs no prompt, and the tiny variant is 9M
parameters, so a laptop CPU answers all 59 series in seconds.

    pip install chronos-forecasting
    python3 tools/chronos-trajectories.py --model amazon/chronos-bolt-tiny --out out.json

Scored by tools/score-external-trajectories.js with the same code as everything on
/insights. The app itself stays dependency-free and never imports this.
"""

import argparse
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(__file__))
from micro_llm_shared import load_series, TARGET  # noqa: E402  (same loader as the LLM script)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--model', default='amazon/chronos-bolt-tiny')
    ap.add_argument('--out', default=None)
    args = ap.parse_args()

    import torch
    from chronos import BaseChronosPipeline

    torch.set_num_threads(os.cpu_count() or 4)
    print(f'loading {args.model} on cpu …', file=sys.stderr)
    pipe = BaseChronosPipeline.from_pretrained(args.model, device_map='cpu', dtype=torch.float32)
    params = sum(p.numel() for p in pipe.model.parameters())

    series = load_series()
    started = time.time()
    contexts = [torch.tensor(s['context'], dtype=torch.float32) for s in series]
    # The median of the predicted distribution, the usual point forecast for Chronos.
    quantiles, _ = pipe.predict_quantiles(contexts, TARGET, [0.1, 0.5, 0.9])
    elapsed = time.time() - started

    preds = {}
    for s, q in zip(series, quantiles):
        median = q[:, 1].tolist()
        preds[s['key']] = [max(0.0, min(100.0, float(v))) for v in median[:TARGET]]

    result = {
        'model': args.model,
        'family': 'foundation',
        'parameters': params,
        'device': 'cpu',
        'series': len(series),
        'seconds': round(elapsed, 1),
        'seconds_per_series': round(elapsed / max(1, len(series)), 3),
        'unparseable': 0,
        'predictions': preds,
    }
    text = json.dumps(result, indent=1)
    if args.out:
        with open(args.out, 'w', encoding='utf-8') as fh:
            fh.write(text + '\n')
        print(f'wrote {args.out}', file=sys.stderr)
    else:
        print(text)


if __name__ == '__main__':
    main()

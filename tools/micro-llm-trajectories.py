#!/usr/bin/env python3
"""Forecast the booking trajectories with a small local language model on the CPU.

The models come from the MicroLLM lab (https://github.com/robss2020/microllm-lab):
135M-class checkpoints meant to run on a laptop. None of them is a time-series
foundation model, but the leaderboard's `llm_zero_shot` row is exactly "a language
model continuing numbers" (the LLMTime recipe), so they can be asked the same
question and scored on the same split.

It writes predictions only. Scoring is done by tools/score-external-trajectories.js
with the same code that scores every other model on /insights, so the numbers are
comparable by construction.

    python3 tools/micro-llm-trajectories.py --model HuggingFaceTB/SmolLM2-135M-Instruct
    python3 tools/micro-llm-trajectories.py --model openai-community/gpt2 --out out.json

Needs torch and transformers (CPU wheels are enough); the app itself stays
dependency-free and never imports this.
"""

import argparse
import csv
import json
import os
import re
import sys
import time
from collections import defaultdict

CSV = os.path.join(os.path.dirname(__file__), '..', 'data', 'trajectories.csv')
CONTEXT, TARGET = 3, 2


def load_series(path=CSV):
    rows = defaultdict(list)
    with open(path, newline='', encoding='utf-8') as fh:
        for row in csv.DictReader(fh):
            rows[row['series_id']].append(row)
    series = []
    for key, items in rows.items():
        items.sort(key=lambda r: int(r['step']))
        values = [float(r['could_travel_rate']) for r in items]
        if len(values) == CONTEXT + TARGET:
            series.append({'key': key, 'context': values[:CONTEXT], 'target': values[CONTEXT:]})
    return series


def build_prompt(context, chat):
    numbers = ', '.join(str(round(v)) for v in context)
    if chat:
        return (
            'Continue the number sequence. It is a percentage measured at three times before an event '
            'and it usually keeps moving the same way.\n'
            f'Sequence: {numbers}\n'
            'Write only the next two numbers, separated by a comma.'
        )
    # A completion model has no instructions to follow: give it the pattern itself.
    return f'Series: {numbers}, '


NUMBER = re.compile(r'-?\d+(?:\.\d+)?')


def parse_two(text, fallback):
    found = [float(x) for x in NUMBER.findall(text)]
    found = [v for v in found if 0 <= v <= 100]
    if len(found) >= TARGET:
        return found[:TARGET]
    if len(found) == 1:
        return [found[0], found[0]]
    return [fallback, fallback]  # persistence, so a mute model is not silently favoured


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--model', default='HuggingFaceTB/SmolLM2-135M-Instruct')
    ap.add_argument('--out', default=None)
    ap.add_argument('--limit', type=int, default=0, help='only the first N series, for a quick look')
    ap.add_argument('--max-new-tokens', type=int, default=16)
    args = ap.parse_args()

    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer

    torch.set_num_threads(os.cpu_count() or 4)
    print(f'loading {args.model} on cpu …', file=sys.stderr)
    tok = AutoTokenizer.from_pretrained(args.model)
    model = AutoModelForCausalLM.from_pretrained(args.model, dtype=torch.float32).eval()
    chat = tok.chat_template is not None
    params = sum(p.numel() for p in model.parameters())

    series = load_series()
    if args.limit:
        series = series[:args.limit]

    preds, raw, started, used_fallback = {}, {}, time.time(), 0
    for i, s in enumerate(series, 1):
        prompt = build_prompt(s['context'], chat)
        if chat:
            text = tok.apply_chat_template([{'role': 'user', 'content': prompt}],
                                           tokenize=False, add_generation_prompt=True)
        else:
            text = prompt
        inputs = tok(text, return_tensors='pt')
        with torch.no_grad():
            out = model.generate(**inputs, max_new_tokens=args.max_new_tokens,
                                 do_sample=False, pad_token_id=tok.eos_token_id)
        answer = tok.decode(out[0][inputs['input_ids'].shape[1]:], skip_special_tokens=True)
        last = s['context'][-1]
        guess = parse_two(answer, last)
        if guess == [last, last]:
            used_fallback += 1
        preds[s['key']] = guess
        raw[s['key']] = answer.strip()[:120]
        if i % 10 == 0 or i == len(series):
            print(f'  {i}/{len(series)} series, {time.time() - started:.1f}s', file=sys.stderr)

    elapsed = time.time() - started
    result = {
        'model': args.model,
        'parameters': params,
        'device': 'cpu',
        'chat_template': chat,
        'series': len(series),
        'seconds': round(elapsed, 1),
        'seconds_per_series': round(elapsed / max(1, len(series)), 2),
        'unparseable': used_fallback,
        'predictions': preds,
        'samples': dict(list(raw.items())[:5]),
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

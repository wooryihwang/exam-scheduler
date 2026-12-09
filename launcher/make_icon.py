# -*- coding: utf-8 -*-
"""고사시간표 시스템 아이콘(app.ico) 만들기 — 초록 타일 위 체크된 시험지와 노란 연필
1024px 로 그린 뒤 줄여서 16~256px 아이콘으로 저장한다.
"""
import os
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
S = 1024


def vgrad(w, h, top, bottom):
    g = Image.new('RGBA', (w, h))
    d = ImageDraw.Draw(g)
    for y in range(h):
        t = y / max(1, h - 1)
        d.line([(0, y), (w, y)], fill=tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3)) + (255,))
    return g


def mask_round(w, h, r):
    m = Image.new('L', (w, h), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, w - 1, h - 1], radius=r, fill=255)
    return m


img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
# 초록 둥근 타일
img.paste(vgrad(S - 40, S - 40, (22, 128, 104), (12, 84, 70)), (20, 20), mask_round(S - 40, S - 40, 210))
# 시험지 그림자 + 종이
px, py, pw, ph = 190, 150, 560, 730
sh = Image.new('RGBA', (S, S), (0, 0, 0, 0))
ImageDraw.Draw(sh).rounded_rectangle([px + 4, py + 24, px + pw + 4, py + ph + 24], radius=50, fill=(0, 0, 0, 120))
img.alpha_composite(sh.filter(ImageFilter.GaussianBlur(22)))
img.paste(Image.new('RGBA', (pw, ph), (255, 255, 255, 255)), (px, py), mask_round(pw, ph, 50))
d = ImageDraw.Draw(img)
d.rounded_rectangle([px + 170, py - 40, px + pw - 170, py + 60], radius=30, fill=(51, 65, 85))  # 집게
for k in range(4):
    y = py + 170 + k * 140
    done = k < 3
    d.rounded_rectangle([px + 60, y - 38, px + 136, y + 38], radius=16, fill=(220, 252, 231) if done else (241, 245, 249), outline=(22, 128, 104) if done else (203, 213, 225), width=10)
    if done:
        d.line([(px + 76, y), (px + 94, y + 20), (px + 124, y - 22)], fill=(22, 128, 104), width=14, joint='curve')
    d.rounded_rectangle([px + 170, y - 16, px + pw - 70, y + 16], radius=16, fill=(203, 213, 225))
# 노란 연필 (대각선)
pen = Image.new('RGBA', (S, S), (0, 0, 0, 0))
pd = ImageDraw.Draw(pen)
pd.rounded_rectangle([430, 470, 530, 940], radius=18, fill=(250, 204, 21))
pd.rectangle([430, 470, 530, 540], fill=(244, 114, 182))
pd.rectangle([430, 540, 530, 570], fill=(148, 163, 184))
pd.polygon([(430, 940), (530, 940), (480, 1030)], fill=(254, 243, 199))
pd.polygon([(462, 1000), (498, 1000), (480, 1030)], fill=(51, 65, 85))
pen = pen.rotate(-35, center=(480, 750), resample=Image.BICUBIC)
img.alpha_composite(pen, (260, -120))

sizes = [256, 128, 64, 48, 32, 24, 16]
icons = [img.resize((n, n), Image.LANCZOS) for n in sizes]
icons[0].save(os.path.join(HERE, 'app.ico'), sizes=[(n, n) for n in sizes], append_images=icons[1:])
print('app.ico 생성')

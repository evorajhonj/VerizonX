package utils

import (
	"bytes"
	"compress/gzip"
	"encoding/binary"
	"errors"
	"io"
	"os"
	"unicode/utf8"
)

type ConsoleFont struct {
	Width     uint32
	Height    uint32
	CharCount uint32
	KernelBuf []byte
	UniPairs  []UniPair
}

type UniPair struct {
	Unicode uint16
	FontPos uint16
}

func ParsePSFFont(path string) (*ConsoleFont, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	if len(raw) >= 2 && raw[0] == 0x1f && raw[1] == 0x8b {
		zr, err := gzip.NewReader(bytes.NewReader(raw))
		if err != nil {
			return nil, err
		}
		defer zr.Close()
		raw, err = io.ReadAll(io.LimitReader(zr, 2<<20))
		if err != nil {
			return nil, err
		}
	}
	return ParsePSFBytes(raw)
}

func ParsePSFBytes(b []byte) (*ConsoleFont, error) {
	if len(b) >= 32 && b[0] == 0x72 && b[1] == 0xb5 && b[2] == 0x4a && b[3] == 0x86 {
		hdrSize := binary.LittleEndian.Uint32(b[8:12])
		flags := binary.LittleEndian.Uint32(b[12:16])
		count := binary.LittleEndian.Uint32(b[16:20])
		charSize := binary.LittleEndian.Uint32(b[20:24])
		height := binary.LittleEndian.Uint32(b[24:28])
		width := binary.LittleEndian.Uint32(b[28:32])

		if width == 0 || width > 32 || height == 0 || height > 32 || count == 0 || count > 512 {
			return nil, errors.New("unsupported PSF2 dimensions")
		}
		pitch := (width + 7) / 8
		if charSize < height*pitch || uint64(hdrSize)+uint64(count)*uint64(charSize) > uint64(len(b)) {
			return nil, errors.New("truncated PSF2 glyph table")
		}

		slotStride := 32 * pitch
		kbuf := make([]byte, count*slotStride)
		for i := uint32(0); i < count; i++ {
			srcOff := hdrSize + i*charSize
			dstOff := i * slotStride
			copy(kbuf[dstOff:dstOff+height*pitch], b[srcOff:srcOff+height*pitch])
		}

		var pairs []UniPair
		if flags&1 != 0 {
			pos := int(hdrSize + count*charSize)
			for glyph := uint16(0); uint32(glyph) < count && pos < len(b); glyph++ {
				inSeq := false
				for pos < len(b) {
					c := b[pos]
					if c == 0xFF {
						pos++
						break
					}
					if c == 0xFE {
						inSeq = true
						pos++
						continue
					}
					r, w := utf8.DecodeRune(b[pos:])
					if r == utf8.RuneError && w <= 1 {
						pos++
						continue
					}
					pos += w
					if !inSeq && r <= 0xFFFF {
						pairs = append(pairs, UniPair{Unicode: uint16(r), FontPos: glyph})
					}
				}
			}
		}

		return &ConsoleFont{
			Width:     width,
			Height:    height,
			CharCount: count,
			KernelBuf: kbuf,
			UniPairs:  pairs,
		}, nil
	}

	if len(b) >= 4 && b[0] == 0x36 && b[1] == 0x04 {
		mode := b[2]
		height := uint32(b[3])
		if height == 0 || height > 32 {
			return nil, errors.New("unsupported PSF1 height")
		}
		count := uint32(256)
		if mode&0x01 != 0 {
			count = 512
		}
		if uint64(4)+uint64(count)*uint64(height) > uint64(len(b)) {
			return nil, errors.New("truncated PSF1 glyph table")
		}
		kbuf := make([]byte, count*32)
		for i := uint32(0); i < count; i++ {
			copy(kbuf[i*32:i*32+height], b[4+i*height:4+(i+1)*height])
		}
		var pairs []UniPair
		if mode&0x02 != 0 || mode&0x04 != 0 {
			pos := int(4 + count*height)
			for glyph := uint16(0); uint32(glyph) < count && pos+1 < len(b); glyph++ {
				inSeq := false
				for pos+1 < len(b) {
					u := binary.LittleEndian.Uint16(b[pos : pos+2])
					pos += 2
					if u == 0xFFFF {
						break
					}
					if u == 0xFFFE {
						inSeq = true
						continue
					}
					if !inSeq {
						pairs = append(pairs, UniPair{Unicode: u, FontPos: glyph})
					}
				}
			}
		}
		return &ConsoleFont{
			Width:     8,
			Height:    height,
			CharCount: count,
			KernelBuf: kbuf,
			UniPairs:  pairs,
		}, nil
	}

	return nil, errors.New("unrecognized PSF font header")
}

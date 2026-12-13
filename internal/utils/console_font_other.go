//go:build !linux

package utils

func ApplyConsoleFont(fontPath string) error {
	_, err := ParsePSFFont(fontPath)
	return err
}

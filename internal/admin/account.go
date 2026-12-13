package admin

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"golang.org/x/crypto/argon2"
)

const Directory = "/etc/veritonfi"
const algorithm = "argon2id-v19-m19456-t2-p1"

var username = regexp.MustCompile("^[A-Za-z0-9][A-Za-z0-9_.-]{2,31}$")
var ErrInvalid = errors.New("use a valid username and a password of 15–128 characters")
var ErrUnavailable = errors.New("admin account unavailable")

type record struct {
	Username   string
	Algorithm  string
	Salt, Hash []byte
}

type Account struct {
	mu     sync.RWMutex
	dir    string
	record record
	token  string
	until  time.Time
}

func digest(pass string, salt []byte) []byte {
	return argon2.IDKey([]byte(pass), salt, 2, 19*1024, 1, 32)
}

func makeRecord(user, pass string) (record, error) {
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return record{}, err
	}
	return record{user, algorithm, salt, digest(pass, salt)}, nil
}

func FromEnv(user, pass string) (*Account, error) {
	if user == "" {
		user = "admin"
	}
	if pass == "" || !username.MatchString(user) {
		return nil, ErrUnavailable
	}
	r, err := makeRecord(user, pass)
	if err != nil {
		return nil, err
	}
	return &Account{record: r}, nil
}

func Open(dir string) (*Account, error) {
	a := &Account{dir: dir}
	data, err := os.ReadFile(filepath.Join(dir, "admin.json"))
	if err == nil {
		var rec record
		if json.Unmarshal(data, &rec) != nil || rec.Algorithm != algorithm || !username.MatchString(rec.Username) || len(rec.Salt) != 16 || len(rec.Hash) != 32 {
			return nil, ErrUnavailable
		}
		a.record = rec
		return a, nil
	}
	if !os.IsNotExist(err) {
		return nil, err
	}

	old := filepath.Join(dir, "admin.pass")
	data, err = os.ReadFile(old)
	if err == nil {
		password := strings.TrimSpace(string(data))
		if password == "" {
			return nil, ErrUnavailable
		}
		if err = a.save("admin", password); err != nil {
			return nil, err
		}
		if err = os.Remove(old); err != nil {
			return nil, err
		}
		return a, nil
	}
	if !os.IsNotExist(err) {
		return nil, err
	}
	if _, err = os.Stat(filepath.Join(dir, "setup.pending")); err != nil {
		return nil, ErrUnavailable
	}
	token := make([]byte, 32)
	if _, err = rand.Read(token); err != nil {
		return nil, err
	}
	a.token = hex.EncodeToString(token)
	a.until = time.Now().Add(15 * time.Minute)
	return a, nil
}

func (a *Account) Name() string {
	if a == nil {
		return ""
	}
	a.mu.RLock()
	defer a.mu.RUnlock()
	return a.record.Username
}

func (a *Account) SetupToken() string {
	if a == nil {
		return ""
	}
	a.mu.RLock()
	defer a.mu.RUnlock()
	if time.Now().Before(a.until) {
		return a.token
	}
	return ""
}

func (a *Account) Writable() bool { return a != nil && a.dir != "" }
func (a *Account) Verify(user, pass string) bool {
	if a == nil || pass == "" || len(pass) > 512 {
		return false
	}
	a.mu.RLock()
	r := a.record
	a.mu.RUnlock()
	if r.Username == "" {
		return false
	}
	ok := subtle.ConstantTimeCompare(digest(pass, r.Salt), r.Hash)
	return ok == 1 && user == r.Username
}

func (a *Account) Setup(token, user, pass string) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.token == "" || !time.Now().Before(a.until) || subtle.ConstantTimeCompare([]byte(token), []byte(a.token)) != 1 {
		return ErrUnavailable
	}
	return a.update(user, pass)
}

func (a *Account) Change(user, pass string) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.record.Username == "" {
		return ErrUnavailable
	}
	return a.update(user, pass)
}

func ResetLocal(dir, user, pass string) error {
	a := &Account{dir: dir}
	return a.update(user, pass)
}

func (a *Account) update(user, pass string) error {
	n := utf8.RuneCountInString(pass)
	if !username.MatchString(user) || !utf8.ValidString(pass) || n < 15 || n > 128 || strings.TrimSpace(pass) == "" || strings.EqualFold(user, pass) || strings.ContainsAny(pass, "\r\n\x00") {
		return ErrInvalid
	}
	return a.save(user, pass)
}

func (a *Account) save(user, pass string) error {
	if a.dir == "" {
		return ErrUnavailable
	}
	r, err := makeRecord(user, pass)
	if err != nil {
		return err
	}
	f, err := os.CreateTemp(a.dir, ".account-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	err = json.NewEncoder(f).Encode(r)
	if err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	if err = os.Rename(f.Name(), filepath.Join(a.dir, "admin.json")); err != nil {
		return err
	}
	a.record = r
	a.token = ""
	os.Remove(filepath.Join(a.dir, "setup.pending"))
	return nil
}

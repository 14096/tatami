UUID := tatami@14096.github.io
DIST := dist/$(UUID)
DEST := $(HOME)/.local/share/gnome-shell/extensions/$(UUID)

.DEFAULT_GOAL := build

.PHONY: help build test check pack install enable disable uninstall clean

help:
	@echo "make build      build the extension into dist/"
	@echo "make test       run the tiling tests"
	@echo "make check      type-check and test"
	@echo "make pack       zip the extension for sharing"
	@echo "make install    install for the current user"
	@echo "make enable     enable the installed extension"
	@echo "make disable    disable it, restoring GNOME settings"
	@echo "make uninstall  disable and remove it"
	@echo "make clean      delete build output"

build: node_modules
	rm -rf build $(DIST)
	npx tsc
	mkdir -p $(DIST)
	cp -r extension/. $(DIST)
	cp LICENSE $(DIST)
	cp -r build/src/. $(DIST)
	glib-compile-schemas --strict $(DIST)/schemas

test: node_modules
	npm test

check: node_modules
	npm run check

pack: build
	rm -f dist/$(UUID).shell-extension.zip
	cd $(DIST) && zip -qr ../$(UUID).shell-extension.zip .

install: build
	rm -rf $(DEST)
	mkdir -p $(DEST)
	cp -r $(DIST)/. $(DEST)

enable:
	gnome-extensions enable $(UUID)

disable:
	gnome-extensions disable $(UUID)

uninstall:
	-gnome-extensions disable $(UUID)
	rm -rf $(DEST)

clean:
	rm -rf build dist

node_modules: package.json
	npm install
	touch node_modules

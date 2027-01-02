// Makes docs/runners-architecture.pdf from the diagrams in docs/images/, one on each page. Only on macOS:
// swift scripts/runners-pdf.swift
import AppKit

let docs = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("docs")
let margin = 24.0
var page = CGRect(x: 0, y: 0, width: 842, height: 595) // A4, landscape, in points
let pdf = CGContext(docs.appendingPathComponent("runners-architecture.pdf") as CFURL, mediaBox: &page, nil)!

NSGraphicsContext.current = NSGraphicsContext(cgContext: pdf, flipped: false)
for name in ["runners-architecture", "runners-pipeline"] {
	guard let image = NSImage(contentsOf: docs.appendingPathComponent("images/\(name).svg")) else {
		fatalError("Cannot read \(name).svg")
	}
	let space = page.insetBy(dx: margin, dy: margin)
	let scale = min(space.width / image.size.width, space.height / image.size.height)
	let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
	pdf.beginPDFPage(nil)
	image.draw(in: CGRect(x: page.midX - size.width / 2, y: page.midY - size.height / 2, width: size.width, height: size.height))
	pdf.endPDFPage()
}
pdf.closePDF()

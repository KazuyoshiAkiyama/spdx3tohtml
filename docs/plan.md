# Plan: a self-contained viewer and editor for SPDX 3 JSON-LD

This file is the planning document, translated into English. The working title in the original plan was "SPDX Workbench". The sketch of the single file was named `SPDX-Workbench.html`. Neither name is the product name. The product name is `spdx3tohtml`.

Plan category: a tool that helps people manage and edit an SBOM
Target standard: SPDX 3.x JSON-LD
Delivery form: a self-contained HTML application

---

## 1. Outline

### 1.1 Background and the problem

SPDX 3 expands the data model far beyond SPDX 2.x. It represents information as a graph based on RDF.

That structure is a useful way to express the relationships among software components, files, licenses, vulnerabilities, build information, and supply-chain information.

A typical spreadsheet is a poor way to browse or edit a graph of that kind.

Turning the graph into tables also splits Relationship objects and the references between Elements across several sheets. Keeping those tables consistent, and rebuilding the graph from them, is the hard part.

### 1.2 Purpose

Build a GUI tool that reads SPDX 3 JSON-LD directly and carries browsing, search, editing, validation, and output through in one place.

The tool should offer the kind of operation a spreadsheet offers, and at the same time make full use of the SPDX 3 graph.

It should need no particular server and no dedicated runtime. Opening one HTML file in a browser is enough.

### 1.3 Basic approach

The approach is as follows.

1. Graph first: browse and operate on the information with the graph at the center.
2. Spreadsheet-like: search, filter, sort, and bulk-edit in the way a spreadsheet does.
3. Native editing: edit the SPDX data model directly, with that model understood.
4. Self-contained: put the application and the SBOM data in one HTML file, and run offline.

---

## 2. System concept

### 2.1 How it is distributed and run

One HTML file contains the application and the SPDX JSON-LD. The original plan sketched that file under the name recorded at the top of this document. The command writes `spdx3tohtml.html` when it reads standard input.

```text
one HTML file
├── Application
│   ├── HTML
│   ├── CSS
│   ├── JavaScript
│   └── Libraries
│       ├── Graph visualization
│       ├── JSON-LD processing
│       ├── SPDX model processing
│       └── Validation
└── SPDX data
    └── application/ld+json
        ├── @context
        └── @graph
```

A person opens the HTML file in a browser and can start browsing and editing the SBOM.

No server, no database, and no install step is required.

### 2.2 How data is kept

- The SPDX JSON-LD document is the source of truth.
- Internally, Elements and Relationships are kept as a graph.
- A GUI operation is reflected in the internal data model.
- Saving serializes the model again as SPDX 3 JSON-LD.
- The application code and the SBOM data are separated logically.
- Edit history and temporary UI state are not mixed into the SPDX data itself.

### 2.3 Page layout

The basic page has five regions.

1. Graph view: the whole structure and the relationships, drawn as a graph.
2. Table view: a list, with search and bulk operations.
3. Detail inspector: the detail of the selected Element, and editing.
4. Filter / search: pick out Elements by a condition.
5. Validation panel: the result of structural, semantic, and reference checks.

Each view reads the same data model. An edit made in any view shows up in the others at once.

---

## 3. Required features

### 3.1 Graph viewer

This is the center of the tool.

Elements are nodes and Relationships are edges, so the structure of the whole SBOM can be seen.

The viewer provides these operations.

- Show every Element as a node.
- Show every Relationship as an edge.
- Select a node or an edge.
- Move a node.
- Zoom in and out.
- Pan.
- Search by node name, id, and type.
- Follow the related elements from the selected node.
- Expand and collapse neighboring nodes.
- Show the subgraph centered on a chosen node.
- Show the count of visible nodes and edges.
- Change color and shape by the kind of node.
- Change line style and color by the kind of Relationship.
- Switch the layout.

2.5-dimensional display

In addition to an ordinary two-dimensional graph, provide a 2.5-dimensional display that gives the depth axis a meaning.

This is not a matter of placing nodes in a plain 3D space. Depth carries classification and hierarchy, so a complicated graph stays readable.

The display can use these axes.

- X/Y axes: relationships between Elements.
- Z axis: classification, profile, and hierarchy of an Element.
- Layers: classes such as Software, Package, File, and Vulnerability.
- Clusters: one Package, or another related group.
- Movement along the depth axis: switching between layers.

A Relationship that crosses layers is still shown, so the connection between the pieces of information is not lost.

Display modes:

| Mode | Use |
|---|---|
| Force-directed | An overview of the relationships |
| Hierarchical | Hierarchy and dependencies |
| Radial | Exploration centered on one Element |
| Cluster | Grouping by Package or by another class |
| Layered 2.5D | Classification and hierarchy shown as depth |
| Relationship Map | A view focused on one kind of Relationship |

### 3.2 Table viewer

Provide the operations people use in a spreadsheet such as Excel.

The table can show these lists.

- Element list
- Package list
- File list
- Relationship list
- License list
- Vulnerability list
- Agent list
- A list for each profile and Element type
- A list of any chosen set of Elements

The table provides these operations.

- Show or hide a column
- Change column order
- Change column width
- Sort
- Sort by several conditions
- Filter
- Filter several columns at once
- Group
- Collapse a group
- Freeze a column
- Select a row
- Select several rows
- Copy and paste
- Export CSV
- Export what is on screen

Filter conditions

The conditions below can be combined.

- Element type
- spdxId
- Name
- Version
- License
- Supplier
- Originator
- Relationship type
- External Identifier
- External Reference
- Creation time
- Any property
- A relationship to a particular Element
- Whether a property is present
- An exact match or a partial match
- A comparison or a range

Compound conditions use AND and OR.

Bulk operations

Several Elements can be selected, and a shared property can be edited for all of them.

- Change a property in bulk
- Add a property in bulk
- Delete a property in bulk
- Add a Relationship in bulk
- Delete a Relationship in bulk
- Delete an Element in bulk
- Classify Elements in bulk
- Export only the selected Elements

### 3.3 Element detail and editing

Show the properties of the selected Element in detail.

The inspector provides these operations.

- Show the Element type
- Show the spdxId
- Show every property
- Add, change, and delete a property
- Edit the value with a control that follows its type
- Edit an External Identifier
- Edit an External Reference
- Edit an Annotation
- List related Elements
- List Relationships
- Jump to a related Element

Property editing

The editor follows the data type of the property.

| Data type | Editor |
|---|---|
| String | Text field |
| Boolean | Checkbox |
| Integer / Number | Number field |
| DateTime | Date and time field |
| Enumeration | A list to choose from |
| Element reference | Search and select an Element |
| Array | Edit several items |
| Complex object | A form for that object |

An unknown property, and a property from an extension profile, should still be editable in a general way by consulting the definition of the property.

### 3.4 Creating and deleting an Element

A person can create a new Element, not only edit an existing one.

Creation covers these steps.

- Choose the Element type
- Generate the property form that matches the type
- Generate an spdxId
- Check required properties
- Add an optional property
- Choose what the new Element refers to
- Show the detail immediately after creation

Creation can start from these aids.

- Duplicate an existing Element
- Create from a template
- Start from a Package skeleton
- Start from a File skeleton
- Start from a License skeleton
- Create a Relationship at the same time

Deletion covers these steps.

- Delete one Element
- Delete several Elements
- Show what refers to the Element and what it refers to
- Show the Relationships the deletion would affect
- Ask for confirmation before deleting
- Restore with undo

When an Element that is still referenced is deleted, the tool tells the person how the related Relationships will be treated.

### 3.5 Relationship editing

This is a central feature for working with the SPDX 3 graph.

The editor provides these operations.

- Create a Relationship
- Edit a Relationship
- Delete a Relationship
- Change `from` and `to`
- Choose the Relationship type
- Edit related properties
- Support a Relationship that has several `to` Elements

The graph provides these operations.

- Create a Relationship by dragging between nodes
- Choose the Relationship type
- Select and edit an existing Relationship
- Delete an edge
- Change the Element at the other end
- Create Relationships among several nodes at once

A Relationship is not only a line. It is kept as its own SPDX Element, and its own properties and identifier can be edited.

---

## 4. Search and exploration

### 4.1 Full-text search

- Search by Element name
- Search by spdxId
- Search by a property value
- Partial match
- Several keywords
- Case-sensitive and case-insensitive search
- Regular expressions
- Jump from a search result to the Element

### 4.2 Graph exploration

- Find the nodes next to a chosen Element
- N-hop search
- Limit the walk to one Relationship type
- Search for whether one Element can reach another
- Collect every Element related to a chosen Element
- Look up a dependency in reverse
- Find isolated nodes that have no relationship
- Extract the subgraph that meets a condition

### 4.3 Saved search conditions

A search or a filter can be saved and used again.

A saved condition can name a set such as one of these.

- A Package with a particular license
- A Package that has a vulnerability attached
- A Package with no supplier
- An Element that is missing an External Reference
- Every File related to a particular Package
- An Element that has a particular Relationship

---

## 5. Data quality and validation

As an editor, the tool checks data quality against the SPDX 3 specification.

### 5.1 Structural validation

- JSON syntax
- JSON Schema
- Required properties
- Property types
- Enumeration values
- The SPDX JSON-LD serialization rules

### 5.2 Semantic validation

- Validation with SHACL
- Consistency between properties
- Whether the Element type and its properties fit
- Whether a Relationship is valid
- Required references
- Constraints that come from a profile

### 5.3 Reference integrity

- Detect a duplicate spdxId
- Detect a reference to an Element that does not exist
- Detect an invalid Relationship
- Detect an isolated Element
- Detect and show a cycle
- Detect an incomplete property

### 5.4 Showing the result

Results are classified as error, warning, and information.

A result can jump straight to the Element it names.

---

## 6. Edit history and diffs

### 6.1 Undo / redo

- Undo one operation
- Redo one operation
- Restore a run of operations
- Restore the state from before the edit

### 6.2 Change history

- Record the Element that changed
- Record the property that changed
- Show the value before and after
- Record an Element that was created
- Record an Element that was deleted
- Record a change to a Relationship

### 6.3 Diff

Compare two SPDX files and show the difference.

- An Element was added
- An Element was deleted
- A property changed
- A Relationship was added or deleted
- A property of a Relationship changed
- The overall structure differs

The diff can be shown both on the graph and in the table.

---

## 7. Import and export

### 7.1 Import

- SPDX 3 JSON-LD
- A self-contained HTML file
- CSV
- XLSX, as a later extension

CSV and XLSX are not the source of truth. They are a way to take in data that already exists in a workflow, and a way to edit or exchange part of a document.

### 7.2 Export

- SPDX 3 JSON-LD
- A self-contained HTML file
- CSV
- XLSX
- A picture of the graph (PNG / SVG)
- A validation report

### 7.3 What happens on save

Saving does the following, in order.

1. Check that the internal data model is consistent.
2. Convert it to SPDX JSON-LD.
3. Validate with JSON Schema.
4. Validate with SHACL.
5. Export.
6. Embed the result in HTML again when that output was requested.

The tool can write the SPDX JSON-LD document alone, and it can write the HTML file that includes the application.

---

## 8. Features that would help in operation

The features below sit on top of the basic set. They make day-to-day use easier.

### 8.1 Graph analysis

- Rank nodes by degree
- Show centrality
- Show how far the influence of a node reaches
- Show the depth of a dependency
- Detect clusters
- Show how dense the Relationships are
- Detect isolated nodes

### 8.2 License analysis

- List the licenses of each Package
- Count by license
- Compare several licenses
- Detect missing license information
- Show and edit a license expression
- Check against the license list

### 8.3 Vulnerability analysis

- Show how a Vulnerability relates to a Package
- List vulnerability information
- Show the reach of a vulnerability
- Inspect VEX-related information
- Pick out Elements that have not been assessed
- Show a diff of vulnerability information

### 8.4 Help filling in data

- Detect a property that was left empty
- Suggest a value for a property
- Search for a similar Element
- Help the person type from information that is already present
- Check an External Reference
- Suggest Elements that may be duplicates

### 8.5 AI assistance

A later version may use AI to fill gaps and to help with analysis.

- Guess information that is missing
- Suggest a Relationship
- Help classify license information
- Detect duplicate Elements
- Detect a data shape that looks wrong
- Explain a validation error
- Accept an edit instruction written in ordinary language

A change proposed by AI is not applied on its own. It is applied after the person checks it and accepts it.

### 8.6 Workflow connections

- Review and approve an SBOM
- Add a comment or an Annotation
- Review an edit diff
- Compare with an SBOM from outside
- Connect to a Git repository
- Validate in CI/CD
- Connect to an SBOM generation tool

---

## 9. System architecture

### 9.1 Basic structure

```text
┌──────────────────────────────────┐
│         Self-contained HTML      │
│                                  │
│  ┌────────────────────────────┐  │
│  │       Presentation Layer   │  │
│  │ Graph / Table / Inspector  │  │
│  │ Search / Filter / Dialog   │  │
│  └──────────────┬─────────────┘  │
│                 │                │
│  ┌──────────────▼─────────────┐  │
│  │       Application Layer    │  │
│  │ Element Manager            │  │
│  │ Relationship Manager       │  │
│  │ Query / Filter Engine      │  │
│  │ Edit History               │  │
│  │ Validation Controller      │  │
│  └──────────────┬─────────────┘  │
│                 │                │
│  ┌──────────────▼─────────────┐  │
│  │        Data Layer          │  │
│  │ SPDX Graph Model           │  │
│  │ JSON-LD Parser             │  │
│  │ JSON-LD Serializer         │  │
│  │ SPDX Model Metadata        │  │
│  └──────────────┬─────────────┘  │
│                 │                │
│  ┌──────────────▼─────────────┐  │
│  │        SPDX Data           │  │
│  │ @context / @graph          │  │
│  └────────────────────────────┘  │
└──────────────────────────────────┘
```

### 9.2 Candidate technologies

| Area | Candidate |
|---|---|
| UI | HTML / CSS / JavaScript |
| Graph drawing | Cytoscape.js |
| 2.5D display | Three.js or a similar library |
| Table | Tabulator or a similar library |
| JSON-LD processing | jsonld.js |
| JSON Schema | Ajv |
| RDF processing | A library that supports RDF/JS |
| SHACL | A validation engine that supports SHACL |

Data is kept in a JavaScript graph model inside the page.

Each feature is a module, so the tool does not depend on one particular technology for every feature.

### 9.3 Internal data model

The UI does not rewrite the JSON-LD directly. It operates through the internal graph model.

- An Element is addressed by id.
- A Relationship is kept as its own Element.
- The type of a property is retained.
- References between Elements are indexed.
- A change from the UI is handled as a command.
- Saving converts the model to canonical SPDX JSON-LD.

The display form and the data structure can therefore change independently.

### 9.4 Security and offline operation

- A connection to an external server is not required.
- JavaScript libraries are bundled into the HTML.
- A string read from the SBOM is not executed as HTML.
- SBOM data is treated as untrusted input.
- An external reference is not fetched automatically.
- Saving stays on the local machine.
- The HTML application code and the SBOM data are clearly separated.

---

## 10. Development order

The features are not all built at once. They are built in stages.

Phase 1: a basic viewer

- Read SPDX 3 JSON-LD
- Turn Elements and Relationships into the internal model
- Show the graph
- Show the table
- Show Element detail
- Search and filter
- Write a self-contained HTML file

Phase 2: editing

- Edit a property
- Add and delete an Element
- Add and delete a Relationship
- Bulk edit
- Undo / redo
- Write JSON-LD again

Phase 3: further exploration and validation

- A 2.5D graph
- Compound filters
- Graph exploration
- JSON Schema validation
- SHACL validation
- Reference-integrity checks
- A diff

Phase 4: support for day-to-day work

- CSV / XLSX exchange
- License analysis
- Vulnerability analysis
- Annotation and review
- Filling gaps with AI
- CI/CD integration

---

## 11. Acceptance criteria

The initial release is accepted when it does at least the following.

1. It can read SPDX 3 JSON-LD.
2. It can keep every Element and Relationship that was read.
3. It can show the data both as a graph and as a table.
4. It can search and filter to any Element.
5. It can change a property of an Element.
6. It can create a new Element.
7. It can add and delete a Relationship.
8. It can write the edited result as SPDX 3 JSON-LD.
9. It can validate the output with JSON Schema.
10. It can run offline as one HTML file.

A further quality bar is that an Element that was not edited, and an unknown extension property, are not destroyed without need.

---

## 12. Expected effect

A person using the tool gains these results.

- The contents of an SBOM can be grasped directly.
- A complicated Relationship can be followed visually.
- The data can be edited without depending on a spreadsheet.
- An inconsistency can be found while editing.
- The tool can be used with no dedicated server and no development environment.

The people who build and operate the tool gain these results.

- SPDX 3 JSON-LD can stay the source of truth.
- The work of converting to tables and rebuilding the graph can be reduced.
- The data structure and the GUI can be extended independently.
- A later AI integration or another automation has a place to attach.
- The tool can grow into one base for generating, editing, validating, and reviewing an SBOM.

---

## 13. Summary of the plan

This plan is not for a tool that only displays SPDX 3 JSON-LD.

It is a plan for a tool that turns a graph-centered data model into a form a person can understand and operate directly.

It aims at the listing, search, and editing that a spreadsheet provides, and it also provides a view of the graph and direct editing of a Relationship, which a spreadsheet does not provide well.

One HTML file keeps distribution, use, and operation small.

The aim at the end is to take SPDX 3 from a format that only a specialist can handle to a practical base of information that anyone can browse, edit, and check.

# What a card of the package tree bundles

[日本語](cards.ja.md)

A card of the package tree stands for the packages that were made together, with the recipe, the Build, and the sources that made them. An SBOM often describes one product as many elements. The card shows them as one thing, so the lines of the tree show only which product needs which other product.

The relationships of the document and the purposes of its packages decide what is bundled. The exceptions [use a name or a package URL](#joined-by-a-name-or-a-package-url), and the page marks them with a dashed border. In the diagrams, a box with a title is one card, and an arrow has the type of its relationship.

![The card libaurora-crypto with three installed packages, its recipe, its Build, and its sources](images/card.en.png)

*The card `libaurora-crypto` of the Yocto-like sample. The recipe generated three packages, and the details list them under **Installed**.*

## At a glance

| The document says | Result |
| --- | --- |
| One Build has several packages as `hasOutput` | [One card](#packages-of-one-build-or-recipe) |
| One recipe `generates` several packages | [One card](#packages-of-one-build-or-recipe) |
| A source package `generates` a product | [One card](#a-product-and-its-source) |
| A source package is `packagedBy` a product | [One card](#a-product-and-its-source) |
| A package `hasVariant` another package | [One card](#variants-of-a-package) |
| A Build `hasInput` a source or a patch | [In **Sources** of the card](#a-product-and-its-source) |
| A package `hasDistributionArtifact` a file | [In **Distribution** of the card](#a-file-for-distribution) |
| A Build has only a file of the package as `hasOutput` | [The Build is not on the card](#the-build-of-a-file-in-a-package) |
| Two packages have the same name, without a relationship | [Two cards](#the-same-name-alone) |
| A package depends on another package | [Two cards with a line](#dependencies-and-contents) |
| A package `contains` another package | [Two cards](#dependencies-and-contents) |
| A package depends on an id that is not in the document | [A card of its own, with a note](#a-dependency-that-is-not-in-the-document) |
| `ancestorOf`, `descendantOf`, `copiedTo`, `patchedBy`, `hasRequirement`, `other` | [Two cards without a line](#relationships-that-the-tree-does-not-read) |

## What is bundled

### Packages of one Build or recipe

Packages are on one card if the same Build has them as `hasOutput`, or if the same recipe `generates` them. A recipe is a package with the purpose `specification`, as in the SBOMs of Yocto.

```mermaid
flowchart LR
  subgraph card["Card: zlib"]
    recipe["zlib<br>specification"] -- generates --> lib["zlib<br>install"]
    recipe -- generates --> dev["zlib-dev<br>install"]
    build(["Build zlib:do_package"]) -- hasOutput --> lib
    build -- hasOutput --> dev
  end
```

The card lists `zlib` and `zlib-dev` under **Installed**, and the recipe and the Build under **Build**. If one package comes from two Builds or two recipes, all packages that the two made are on one card.

### A product and its source

**Sources** lists the inputs that a Build has as `hasInput`. It also lists a package that is `packagedBy` the product, and a package with the purpose `source` that `generates` the product. If a package that `generates` the product does not have the purpose `source`, it is under **Build**. The details group the sources into source code, patches, and other.

```mermaid
flowchart LR
  subgraph card["Card: app"]
    src["app-src<br>source"] -- generates --> app["app<br>application"]
    build(["Build"]) -- hasOutput --> app
    build -- hasInput --> src
    build -- hasInput --> patch["fix.patch<br>patch"]
  end
```

Two cards can list the same source, because two Builds can use one archive. An input that is itself a product, because a Build made it or because its purpose is `install`, is not a source. If it is a package, it has a card of its own.

A source or a recipe that another package depends on also has a card of its own, and stays in the list of its product.

### Variants of a package

A package and its variants are on one card. The `from` of `hasVariant` gives the card its name, its version, and its details.

```mermaid
flowchart LR
  subgraph card["Card: ring 0.17.2"]
    up["ring<br>version 0.17.2"] -- hasVariant --> src["ring<br>version CP4A.261205.010"]
  end
```

The SBOM of Android has such pairs. The card shows the version of the upstream project, and not the number of the Android build.

### A file for distribution

The file of `hasDistributionArtifact` is under **Distribution**, and the Build that made the file is under **Build**.

```mermaid
flowchart LR
  subgraph card["Card: app"]
    app["app"] -- hasDistributionArtifact --> tar[/"app.tar.gz"/]
    build(["Build pack"]) -- hasOutput --> tar
  end
```

### Joined by a name or a package URL

Some documents give a recipe or a Build no relationship to its package. The page then joins them by name or package URL, and draws the joined element with a dashed border. Each of these rules applies only if exactly one recipe matches.

- If the document has no recipe and no Build that made a package, the package is joined to the only recipe with the same name and version. If no recipe has them, the package is joined to the only recipe with the same package URL. A recipe that `generates` another package, or that has a different package URL, does not count.
- A Build that depends on another element, or that another element depends on, is joined by the part of its name before the colon. For example, `zlib:do_compile` is joined to the only recipe with the name `zlib`.

```mermaid
flowchart LR
  subgraph card["Card: ring 1.0"]
    pkg["ring 1.0<br>install"] -. "same name and version" .- recipe["ring 1.0<br>specification"]
  end
```

If two recipes match, the page joins neither, because it cannot know which one is right. If one recipe matches several packages, all of them are on its card.

## What is not bundled

### The same name alone

Two packages with the same name and version are two cards if no relationship and no recipe joins them. They can be different products, such as builds for two processors, and the document does not say that they belong together.

```mermaid
flowchart LR
  subgraph one["Card: ring 1.0"]
    a["ring 1.0"]
  end
  subgraph two["Card: ring 1.0"]
    b["ring 1.0"]
  end
```

To get one card, the producer of the SBOM has to add a relationship, such as `hasVariant`, or a Build or a recipe that made both.

### Dependencies and contents

A dependency joins two cards with a line of the tree and never makes them one card. The types are `dependsOn`, `hasStaticLink`, `hasDynamicLink`, `hasPrerequisite`, `hasOptionalDependency`, `hasProvidedDependency`, `hasOptionalComponent`, `usesTool` to a package, `trainedOn`, `hasDataFile` to an AI model or a dataset, and `hasInput` between two datasets. `hasDataFile` to another element, such as a log, is no dependency, and neither is `hasRequirement`, which leads to a document of requirements. A link between two files counts for the packages that own the files.

```mermaid
flowchart TB
  subgraph one["Card: app"]
    app["app"] -- contains --> bin[/"app.bin"/]
  end
  subgraph two["Card: lib"]
    lib["lib"] -- contains --> a[/"lib.a"/]
  end
  bin -- hasStaticLink --> a
```

Here `lib` is below `app` in the tree. `contains` does not bundle packages either. What a root element of the document contains, such as the packages of an image, is below the card of the root.

A dependency that is not in the product has a note, such as **only for the build** or **only for tests**. Its scope is `build`, `development`, `test`, or `design`, or it has no scope and is a `usesTool` or starts at a recipe or a Build. `hasStaticLink`, `hasDynamicLink`, and `generates` never cause a note, because linked code and the source of a product are in the product, whatever the scope says. If another recipe or Build needs a recipe or a Build, such as `m4-native`, that recipe or Build has a card of its own, even if it has no installed package.

### Relationships that the tree does not read

The tree does not read the other types, so the two packages stay apart, and no line joins them. Examples are `ancestorOf`, `descendantOf`, `copiedTo`, `expandsTo`, `patchedBy`, `hasSpecification`, `hasRequirement`, `usesTool` to something other than a package, and `other`. The details of a package and the graph show these relationships.

### Inputs of earlier Builds

**Sources** has the inputs of the Builds that made the packages of the card, and not the inputs of the Builds before them. What another Build made is not a source.

```mermaid
flowchart TB
  subgraph one["Card: app"]
    link(["Build link"]) -- hasOutput --> app["app"]
  end
  subgraph two["Card: app-core"]
    compile(["Build compile"]) -- hasOutput --> core["app-core"]
    compile -- hasInput --> tar["app.tar.gz"]
  end
  link -- hasInput --> core
```

`app.tar.gz` is a source of `app-core`, and the card `app` lists neither of the two. If `app-core` were a file, `app-core` would be on no card.

### The Build of a file in a package

A Build belongs to a card if its output is a package of the card or the file for distribution. If its output is only a file that the package contains, the Build and its inputs are not on the card.

```mermaid
flowchart LR
  subgraph one["Card: app"]
    app["app"] -- contains --> bin[/"app.bin"/]
  end
  build(["Build"]) -- hasOutput --> bin
  build -- hasInput --> src["app-src"]
```

To get the Build and the sources on the card, the producer of the SBOM has to give the Build the package as `hasOutput` too.

### A dependency that is not in the document

A relationship can lead to an id that no element of the document has. This happens if the other part of the product has an SBOM of its own, or if a tool left the element out. The tree then shows a card in place of the missing package, with the id as its name, a dotted border, and the note "not in this document".

- The card counts as a dependency in the tree and in the column **Dependencies** of the Packages table. The graph draws the id beside the relationship.
- The details list only what needs it, because nothing else is known.
- A statement about a vulnerability in the id colors no card. The details of the package tree count it under **Vulnerabilities on no card**.
- The card is not an element. **Export JSON-LD** and **Export HTML** write the document without it. In Edit mode, **Create a package with this id** adds a package with the id. From then on it is a normal card, which you can edit and save.
- `NoneElement` and `NoAssertionElement` get no card. They say that there is no dependency, or that nobody knows.

### Elements without a card

- **A file** is not a card. The details list the files of each package of the card: those that it contains and those that it generates.
- **A recipe that nothing uses** is not shown, unless it is a root element. Its details say that it is on no card.
- **An element outside of the document** has a card only if [something depends on it](#a-dependency-that-is-not-in-the-document).

## If a card looks wrong

| You see | Look for |
| --- | --- |
| Two cards for one product | A missing `hasVariant`, `generates`, or `hasOutput`. Packages with equal names are not enough. |
| A card with too many packages | A Build or a recipe with many outputs, or a package that two Builds or two recipes made. |
| A product without sources | A Build without `hasInput`, sources that belong to an earlier Build, or a Build that has only a file of the package as its output. |
| An empty **Installed** | A recipe or a Build that something needs, without a package that it made. |
| A package under **Packages not in the tree** | Neither a dependency nor `contains` leads to it from a root element of the document. |

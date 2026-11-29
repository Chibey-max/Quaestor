"use client";
import React from "react";

/**
 * Minimal DCLogic for the design components: a React class component whose render() feeds renderVals()
 * into the generated template. The design's logic classes use state/setState/props/lifecycle as written.
 */
export class DCLogic extends React.Component {
  render() {
    return this.template(this.renderVals() || {});
  }
}
